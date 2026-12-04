import { Prisma, type ExamOrder, type ExamOrderItem, type ExamResult } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatRun } from "@/lib/run";
import { formatChile } from "@/lib/chileTime";
import { fillBlocks, parseTemplateHtml, type Block } from "@/lib/documents/documentTemplate";
import {
  EXAM_STATUS_LABEL,
  ExamRuleError,
  hasOutOfRange,
  isPdf,
  nextExamStatus,
  parseResultValues,
  resultProgress,
  type ExamOrderStatusValue,
  type ResultValue,
} from "@/lib/exams/examOrders";
import { decryptField, encryptField } from "@/server/security/fieldCrypto";
import { renderDocumentPdf, type SignerInput } from "@/server/documents/documentPdf";
import { documentContext, imageBytes, savePatientDocument } from "@/server/documents/PatientDocumentsService";
import { getImagingFile } from "@/server/imaging/imagingStorage";
import { AuditService } from "@/server/audit/AuditService";
import { deliverEmail } from "@/server/notifications/mailer";
import { InternalAlertsService } from "@/server/internal-alerts/InternalAlertsService";

/**
 * GC04 · Órdenes de examen: se piden desde la consulta o la ficha con exámenes del catálogo de la sede, generan el PDF
 * con la plantilla ORDER (PA07), se entregan al paciente o se envían al laboratorio por correo, y siguen su estado
 * (solicitada, enviada, resultado recibido, revisada). El resultado (PDF o valores) se adjunta a la orden, admite
 * parciales y avisa al profesional que la pidió. Todo es clínico: lo ve solo el personal clínico, con PIN.
 */

export class ExamError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

type Actor = { userId: string; role: string; clinicId: string };
export type ExamSendVia = "lab" | "patient_email" | "hand" | "portal";

type OrderWithAll = ExamOrder & { items: ExamOrderItem[]; results: ExamResult[] };

const enc = (v: string | null | undefined) => (v && v.trim() ? encryptField(v.trim()) : null);
const dec = (v: string | null | undefined) => (v ? decryptField(v) : null);

function rule<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof ExamRuleError) throw new ExamError(error.message, 409);
    throw error;
  }
}

async function userNames(ids: string[]) {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (!unique.length) return new Map<string, string>();
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } },
  });
  return new Map(users.map((u) => [u.id, `${u.profile?.firstName ?? ""} ${u.profile?.lastName ?? ""}`.trim() || u.email]));
}

async function findOrder(clinicId: string, id: string) {
  const o = await prisma.examOrder.findFirst({
    where: { id, clinicId },
    include: { items: { orderBy: { position: "asc" } }, results: { orderBy: { createdAt: "asc" } } },
  });
  if (!o) throw new ExamError("Orden no encontrada.", 404);
  return o;
}

function view(o: OrderWithAll, names: Map<string, string>, labs: Map<string, string>) {
  const status = o.status as ExamOrderStatusValue;
  return {
    id: o.id,
    number: o.number,
    patientId: o.patientId,
    appointmentId: o.appointmentId,
    status,
    statusLabel: EXAM_STATUS_LABEL[status],
    doctorId: o.doctorId,
    doctorName: names.get(o.doctorId) ?? "",
    labId: o.labId,
    labName: o.labId ? (labs.get(o.labId) ?? null) : null,
    indications: dec(o.indications),
    documentId: o.documentId,
    sentAt: o.sentAt?.toISOString() ?? null,
    sentVia: o.sentVia,
    resultAt: o.resultAt?.toISOString() ?? null,
    reviewedAt: o.reviewedAt?.toISOString() ?? null,
    reviewedBy: o.reviewedById ? (names.get(o.reviewedById) ?? "") : null,
    reviewNote: dec(o.reviewNote),
    cancelledAt: o.cancelledAt?.toISOString() ?? null,
    cancelReason: o.cancelReason,
    createdAt: o.createdAt.toISOString(),
    progress: resultProgress(o.items),
    items: o.items.map((i) => ({ id: i.id, name: i.name, code: i.code, resulted: Boolean(i.resultedAt) })),
    results: o.results.map((r) => ({
      id: r.id,
      itemIds: r.itemIds,
      documentId: r.documentId,
      values: r.values ? (JSON.parse(decryptField(r.values)) as ResultValue[]) : [],
      notes: dec(r.notes),
      outOfRange: r.outOfRange,
      createdAt: r.createdAt.toISOString(),
      createdBy: names.get(r.createdById) ?? "",
    })),
  };
}

export type ExamOrderView = ReturnType<typeof view>;

async function views(rows: OrderWithAll[]) {
  const names = await userNames(rows.flatMap((o) => [o.doctorId, o.reviewedById ?? "", ...o.results.map((r) => r.createdById)]));
  const labIds = Array.from(new Set(rows.map((o) => o.labId).filter((x): x is string => Boolean(x))));
  const labs = labIds.length ? await prisma.lab.findMany({ where: { id: { in: labIds } }, select: { id: true, name: true } }) : [];
  const labMap = new Map(labs.map((l) => [l.id, l.name]));
  return rows.map((o) => view(o, names, labMap));
}

/** Plantilla de orden: la del profesional que la pide o la de la sede (la más reciente con texto). */
async function orderTemplate(clinicId: string, doctorId: string) {
  return prisma.formTemplate.findFirst({
    where: { clinicId, templateType: "ORDER", isActive: true, body: { not: null }, OR: [{ ownerDoctorId: doctorId }, { ownerDoctorId: null }] },
    orderBy: [{ ownerDoctorId: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
    select: { id: true, name: true, body: true, version: true, includeLogo: true },
  });
}

const textBlock = (text: string, bold = false): Block => ({ kind: "p", align: "left", runs: [{ text, bold, italic: false }] });

async function renderOrderPdf(o: OrderWithAll, actor: Actor, labName: string | null) {
  const template = await orderTemplate(o.clinicId, o.doctorId);
  // Los datos del profesional son los de quien pide la orden (aunque la cree otra persona).
  const ctx = await documentContext({
    clinicId: o.clinicId,
    patientId: o.patientId,
    appointmentId: o.appointmentId,
    actor: { userId: o.doctorId, role: "DOCTOR" },
    includeLogo: template?.includeLogo ?? true,
  });
  let blocks: Block[];
  if (template?.body) blocks = fillBlocks(parseTemplateHtml(template.body), ctx.values).blocks;
  else {
    const p = ctx.patient;
    blocks = [
      textBlock(`Paciente: ${p.firstName} ${p.lastName}`.trim() + (p.run ? ` · RUT ${formatRun(p.run)}` : "")),
      ...(ctx.values["paciente.edad"] ? [textBlock(`Edad: ${ctx.values["paciente.edad"]}`)] : []),
    ];
  }
  const hasCode = o.items.some((i) => i.code);
  const after: Block[] = [];
  const indications = dec(o.indications);
  if (indications) after.push(textBlock("Indicaciones", true), ...indications.split("\n").map((line) => textBlock(line)));
  if (labName) after.push(textBlock(`Laboratorio: ${labName}`));
  const pro = ctx.professional;
  const signer: SignerInput | null = pro.name
    ? {
        name: pro.name,
        detail: [pro.specialty, pro.rut ? `RUT ${formatRun(pro.rut)}` : null].filter(Boolean).join(" · ") || null,
        signature: actor.userId === o.doctorId ? await imageBytes(pro.signatureUrl) : null,
      }
    : null;
  const pdf = renderDocumentPdf({
    letterhead: ctx.letterhead,
    title: `${template?.name ?? "Orden de examen"} · N.º ${o.number}`,
    blocks,
    table: {
      columns: hasCode
        ? [
            { label: "Código", weight: 18 },
            { label: "Examen", weight: 82 },
          ]
        : [{ label: "Examen", weight: 100 }],
      rows: o.items.map((i) => (hasCode ? [i.code ?? "", i.name] : [i.name])),
    },
    after,
    signer,
    issuedLabel: `Emitida el ${formatChile(ctx.now, "date")}`,
  });
  return { pdf, template, patient: ctx.patient, clinic: ctx.clinic };
}

async function alertDoctor(o: ExamOrder, actor: Actor, patientName: string) {
  if (actor.userId === o.doctorId) return;
  try {
    await InternalAlertsService.createAndDispatch({
      origin: "",
      clinicId: o.clinicId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      doctorId: o.doctorId,
      eventType: "CUSTOM",
      title: "Resultado de examen por revisar",
      // Sin el nombre de los exámenes ni valores: el detalle se ve en la ficha, con PIN.
      message: `Llegó un resultado de la orden N.º ${o.number} de ${patientName}. Revísalo en la ficha.`,
      referenceType: "exam_order",
      referenceId: o.id,
      targetRoles: ["DOCTOR"],
      includeActor: false,
      dispatchEmail: false,
    });
  } catch {
    // La alerta es un aviso extra: el resultado ya quedó guardado.
  }
}

export const ExamOrdersService = {
  // --- Catálogo y laboratorios ----------------------------------------------------------------------------------

  async setup(clinicId: string) {
    const [catalog, labs] = await Promise.all([
      prisma.examCatalogItem.findMany({
        where: { clinicId },
        orderBy: [{ active: "desc" }, { name: "asc" }],
        select: { id: true, name: true, code: true, category: true, active: true },
      }),
      prisma.lab.findMany({
        where: { clinicId },
        orderBy: [{ active: "desc" }, { name: "asc" }],
        select: { id: true, name: true, email: true, phone: true, active: true },
      }),
    ]);
    return { catalog, labs };
  },

  async saveCatalogItem(actor: Actor, input: { id?: string | null; name: string; code?: string | null; category?: string | null; active?: boolean }) {
    const name = input.name.trim().slice(0, 120);
    if (!name) throw new ExamError("Escribe el nombre del examen.");
    const data = { name, code: input.code?.trim().slice(0, 30) || null, category: input.category?.trim().slice(0, 60) || null, active: input.active ?? true };
    try {
      if (input.id) {
        const found = await prisma.examCatalogItem.findFirst({ where: { id: input.id, clinicId: actor.clinicId }, select: { id: true } });
        if (!found) throw new ExamError("Examen no encontrado.", 404);
        return await prisma.examCatalogItem.update({ where: { id: found.id }, data });
      }
      return await prisma.examCatalogItem.create({ data: { ...data, clinicId: actor.clinicId } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ExamError("Ya existe un examen con ese nombre.", 409);
      throw error;
    }
  },

  async saveLab(actor: Actor, input: { id?: string | null; name: string; email?: string | null; phone?: string | null; active?: boolean }) {
    const name = input.name.trim().slice(0, 120);
    if (!name) throw new ExamError("Escribe el nombre del laboratorio.");
    const email = input.email?.trim().toLowerCase().slice(0, 200) || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ExamError("El correo del laboratorio no es válido.");
    const data = { name, email, phone: input.phone?.trim().slice(0, 40) || null, active: input.active ?? true };
    try {
      if (input.id) {
        const found = await prisma.lab.findFirst({ where: { id: input.id, clinicId: actor.clinicId }, select: { id: true } });
        if (!found) throw new ExamError("Laboratorio no encontrado.", 404);
        return await prisma.lab.update({ where: { id: found.id }, data });
      }
      return await prisma.lab.create({ data: { ...data, clinicId: actor.clinicId } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ExamError("Ya existe un laboratorio con ese nombre.", 409);
      throw error;
    }
  },

  // --- Órdenes ----------------------------------------------------------------------------------------------------

  async list(clinicId: string, patientId: string) {
    const rows = await prisma.examOrder.findMany({
      where: { clinicId, patientId },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { items: { orderBy: { position: "asc" } }, results: { orderBy: { createdAt: "asc" } } },
    });
    return views(rows);
  },

  async get(clinicId: string, id: string) {
    return (await views([await findOrder(clinicId, id)]))[0];
  },

  /** Crea la orden y su PDF (queda en Ficha › Documentos como «Exámenes»). */
  async create(
    actor: Actor,
    input: {
      patientId: string;
      appointmentId?: string | null;
      labId?: string | null;
      indications?: string | null;
      items: Array<{ catalogItemId?: string | null; name?: string | null; code?: string | null }>;
    },
  ) {
    const patient = await prisma.patient.findFirst({ where: { id: input.patientId, clinicId: actor.clinicId }, select: { id: true } });
    if (!patient) throw new ExamError("Paciente no encontrado.", 404);
    if (!input.items.length) throw new ExamError("Elige al menos un examen.");
    if (input.items.length > 60) throw new ExamError("Demasiados exámenes en una orden.");
    const appointment = input.appointmentId
      ? await prisma.appointment.findFirst({
          where: { id: input.appointmentId, clinicId: actor.clinicId, patientId: input.patientId },
          select: { id: true, doctorId: true },
        })
      : null;
    if (input.appointmentId && !appointment) throw new ExamError("La cita no es de este paciente.");
    const lab = input.labId
      ? await prisma.lab.findFirst({ where: { id: input.labId, clinicId: actor.clinicId, active: true }, select: { id: true, name: true } })
      : null;
    if (input.labId && !lab) throw new ExamError("Laboratorio no encontrado.", 404);
    const catalogIds = input.items.map((i) => i.catalogItemId).filter((x): x is string => Boolean(x));
    const catalog = catalogIds.length
      ? await prisma.examCatalogItem.findMany({ where: { id: { in: catalogIds }, clinicId: actor.clinicId }, select: { id: true, name: true, code: true } })
      : [];
    const byId = new Map(catalog.map((c) => [c.id, c]));
    const items = input.items.map((raw, position) => {
      const c = raw.catalogItemId ? byId.get(raw.catalogItemId) : null;
      if (raw.catalogItemId && !c) throw new ExamError("Un examen no existe en el catálogo de la sede.");
      const name = (c?.name ?? raw.name ?? "").trim().slice(0, 160);
      if (!name) throw new ExamError("Cada examen necesita un nombre.");
      return { position, catalogItemId: c?.id ?? null, name, code: (c?.code ?? raw.code ?? "").trim().slice(0, 30) || null };
    });
    // Pide la orden el profesional que atiende; si la crea otra persona, queda a nombre del profesional de la cita.
    const doctorId = actor.role === "DOCTOR" ? actor.userId : (appointment?.doctorId ?? actor.userId);

    let order: OrderWithAll | null = null;
    for (let attempt = 0; attempt < 4 && !order; attempt++) {
      try {
        order = await prisma.$transaction(
          async (tx) => {
            const last = await tx.examOrder.aggregate({ where: { clinicId: actor.clinicId }, _max: { number: true } });
            return tx.examOrder.create({
              data: {
                clinicId: actor.clinicId,
                patientId: input.patientId,
                number: (last._max.number ?? 0) + 1,
                appointmentId: appointment?.id ?? null,
                doctorId,
                labId: lab?.id ?? null,
                indications: enc(input.indications?.slice(0, 2000)),
                createdById: actor.userId,
                items: { create: items },
              },
              include: { items: { orderBy: { position: "asc" } }, results: true },
            });
          },
          { timeout: 20_000, maxWait: 10_000 },
        );
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && attempt < 3) continue;
        throw error;
      }
    }
    if (!order) throw new ExamError("No se pudo crear la orden. Prueba de nuevo.", 500);

    const { pdf, template } = await renderOrderPdf(order, actor, lab?.name ?? null);
    const doc = await savePatientDocument({
      clinicId: actor.clinicId,
      patientId: input.patientId,
      pdf,
      title: `Orden de examen N.º ${order.number}`,
      templateId: template?.id ?? null,
      templateVersion: template?.version ?? null,
      templateType: "ORDER",
      status: "ISSUED",
      appointmentId: appointment?.id ?? null,
      actor,
      category: "EXAM_ORDER",
    });
    await prisma.examOrder.update({ where: { id: order.id }, data: { documentId: doc.id } });
    await AuditService.record({
      clinicId: actor.clinicId,
      actorId: actor.userId,
      module: "ficha",
      action: "exam_order_created",
      entityType: "patient",
      entityId: input.patientId,
      summary: `Creó la orden de examen N.º ${order.number} (${items.length} ${items.length === 1 ? "examen" : "exámenes"})`,
    });
    return this.get(actor.clinicId, order.id);
  },

  /** Entrega al paciente (en mano, correo o portal) o envío al laboratorio por correo con el PDF. */
  async send(actor: Actor, input: { id: string; via: ExamSendVia[] }) {
    const o = await findOrder(actor.clinicId, input.id);
    const next = rule(() => nextExamStatus(o.status as ExamOrderStatusValue, "SEND"));
    const via = Array.from(new Set(input.via));
    if (!via.length) throw new ExamError("Elige cómo entregarla.");
    if (!o.documentId) throw new ExamError("La orden no tiene PDF.", 409);
    const doc = await prisma.patientDocument.findFirst({ where: { id: o.documentId, clinicId: actor.clinicId, deletedAt: null } });
    if (!doc) throw new ExamError("La orden no tiene PDF.", 409);
    const [patient, clinic, lab] = await Promise.all([
      prisma.patient.findFirst({ where: { id: o.patientId, clinicId: actor.clinicId }, select: { firstName: true, lastName: true, email: true, run: true } }),
      prisma.clinic.findUnique({ where: { id: actor.clinicId }, select: { name: true } }),
      o.labId ? prisma.lab.findFirst({ where: { id: o.labId, clinicId: actor.clinicId }, select: { name: true, email: true } }) : null,
    ]);
    if (!patient || !clinic) throw new ExamError("Paciente no encontrado.", 404);
    if (via.includes("lab") && !lab?.email) throw new ExamError("La orden no tiene un laboratorio con correo.");
    if (via.includes("patient_email") && !patient.email) throw new ExamError("El paciente no tiene correo registrado.");
    const buffer = await getImagingFile(doc);
    const attachment = { filename: `Orden-${o.number}.pdf`, content: buffer, contentType: "application/pdf" };
    if (via.includes("lab") && lab?.email) {
      await deliverEmail({
        to: lab.email,
        subject: `Orden de examen N.º ${o.number} · ${clinic.name}`,
        text: `Hola:\n\n${clinic.name} envía la orden de examen N.º ${o.number} del paciente ${patient.firstName} ${patient.lastName}${patient.run ? ` (RUT ${formatRun(patient.run)})` : ""}. Va adjunta en PDF.\n\nPor favor envíen el resultado respondiendo a este correo.\n\nSaludos,\n${clinic.name}`,
        attachments: [attachment],
      });
    }
    if (via.includes("patient_email") && patient.email) {
      await deliverEmail({
        to: patient.email,
        subject: `Tu orden de examen · ${clinic.name}`,
        text: `Hola ${patient.firstName}:\n\nTe enviamos la orden de examen N.º ${o.number} de ${clinic.name}. Va adjunta en PDF; preséntala en el laboratorio.\n\nSaludos,\n${clinic.name}`,
        attachments: [attachment],
      });
    }
    if (via.includes("portal")) await prisma.patientDocument.update({ where: { id: doc.id }, data: { portalVisible: true } });
    const now = new Date();
    await prisma.examOrder.update({ where: { id: o.id }, data: { status: next, sentAt: now, sentVia: Array.from(new Set([...o.sentVia, ...via])) } });
    await prisma.patientDocument.update({
      where: { id: doc.id },
      data: { status: "SENT", sentAt: now, sentVia: Array.from(new Set([...doc.sentVia, ...via])) },
    });
    const label: Record<ExamSendVia, string> = {
      lab: `al laboratorio${lab ? ` ${lab.name}` : ""}`,
      patient_email: "por correo al paciente",
      hand: "en mano al paciente",
      portal: "en el portal",
    };
    await AuditService.record({
      clinicId: actor.clinicId,
      actorId: actor.userId,
      module: "ficha",
      action: "exam_order_sent",
      entityType: "patient",
      entityId: o.patientId,
      summary: `Entregó la orden de examen N.º ${o.number} ${via.map((v) => label[v]).join(", ")}`,
    });
    return this.get(actor.clinicId, o.id);
  },

  /**
   * Adjunta un resultado (PDF y/o valores). Exige confirmar que es de este paciente. Puede cubrir solo algunos
   * exámenes (parcial). Deja la orden en «resultado recibido» y avisa al profesional que la pidió.
   */
  async addResult(
    actor: Actor,
    input: {
      id: string;
      patientId: string;
      confirmPatient: boolean;
      itemIds?: string[] | null;
      pdf?: Buffer | null;
      values?: unknown;
      notes?: string | null;
      outOfRange?: boolean;
    },
  ) {
    const o = await findOrder(actor.clinicId, input.id);
    if (o.patientId !== input.patientId) throw new ExamError("Orden no encontrada.", 404);
    const next = rule(() => nextExamStatus(o.status as ExamOrderStatusValue, "RESULT"));
    if (!input.confirmPatient) throw new ExamError("Confirma que el resultado es de este paciente (nombre y RUT) antes de adjuntarlo.");
    const values = rule(() => parseResultValues(input.values));
    const pdf = input.pdf && input.pdf.length ? input.pdf : null;
    if (pdf && !isPdf(pdf)) throw new ExamError("El resultado debe ser un PDF.");
    const notes = input.notes?.trim().slice(0, 2000) || null;
    if (!pdf && !values.length && !notes) throw new ExamError("Adjunta el PDF del resultado o escribe los valores.");
    const all = o.items.map((i) => i.id);
    const pending = o.items.filter((i) => !i.resultedAt).map((i) => i.id);
    const itemIds = input.itemIds?.length ? input.itemIds.filter((id) => all.includes(id)) : pending.length ? pending : all;
    if (!itemIds.length) throw new ExamError("Elige a qué exámenes corresponde el resultado.");
    const outOfRange = Boolean(input.outOfRange) || hasOutOfRange(values);

    let documentId: string | null = null;
    if (pdf) {
      const doc = await savePatientDocument({
        clinicId: actor.clinicId,
        patientId: o.patientId,
        pdf,
        title: `Resultado de examen · orden N.º ${o.number}`,
        templateId: null,
        templateVersion: null,
        templateType: "ORDER",
        status: "ISSUED",
        appointmentId: o.appointmentId,
        actor,
        category: "EXAM_RESULT",
      });
      documentId = doc.id;
    }
    const now = new Date();
    await prisma.$transaction(
      async (tx) => {
        await tx.examResult.create({
          data: {
            orderId: o.id,
            clinicId: actor.clinicId,
            patientId: o.patientId,
            itemIds,
            documentId,
            values: values.length ? encryptField(JSON.stringify(values)) : null,
            notes: enc(notes),
            outOfRange,
            patientConfirmedById: actor.userId,
            createdById: actor.userId,
          },
        });
        await tx.examOrderItem.updateMany({ where: { orderId: o.id, id: { in: itemIds }, resultedAt: null }, data: { resultedAt: now } });
        // Un resultado nuevo vuelve a pedir revisión.
        await tx.examOrder.update({ where: { id: o.id }, data: { status: next, resultAt: now, reviewedAt: null, reviewedById: null } });
      },
      { timeout: 20_000, maxWait: 10_000 },
    );
    const patient = await prisma.patient.findFirst({ where: { id: o.patientId }, select: { firstName: true, lastName: true } });
    await alertDoctor(o, actor, patient ? `${patient.firstName} ${patient.lastName}`.trim() : "un paciente");
    const progress = resultProgress(o.items.map((i) => ({ resultedAt: i.resultedAt ?? (itemIds.includes(i.id) ? now : null) })));
    await AuditService.record({
      clinicId: actor.clinicId,
      actorId: actor.userId,
      module: "ficha",
      action: "exam_result_added",
      entityType: "patient",
      entityId: o.patientId,
      summary: `Adjuntó un resultado${progress.partial ? ` parcial (${progress.done} de ${progress.total})` : ""} a la orden de examen N.º ${o.number}${outOfRange ? " con valores fuera de rango" : ""}`,
    });
    return this.get(actor.clinicId, o.id);
  },

  async review(actor: Actor, input: { id: string; note?: string | null }) {
    const o = await findOrder(actor.clinicId, input.id);
    const next = rule(() => nextExamStatus(o.status as ExamOrderStatusValue, "REVIEW"));
    await prisma.examOrder.update({
      where: { id: o.id },
      data: { status: next, reviewedAt: new Date(), reviewedById: actor.userId, reviewNote: enc(input.note?.slice(0, 2000)) },
    });
    await AuditService.record({
      clinicId: actor.clinicId,
      actorId: actor.userId,
      module: "ficha",
      action: "exam_order_reviewed",
      entityType: "patient",
      entityId: o.patientId,
      summary: `Revisó el resultado de la orden de examen N.º ${o.number}`,
    });
    return this.get(actor.clinicId, o.id);
  },

  async cancel(actor: Actor, input: { id: string; reason: string }) {
    const o = await findOrder(actor.clinicId, input.id);
    const next = rule(() => nextExamStatus(o.status as ExamOrderStatusValue, "CANCEL"));
    const reason = input.reason.trim().slice(0, 300);
    if (reason.length < 3) throw new ExamError("Escribe el motivo.");
    await prisma.examOrder.update({ where: { id: o.id }, data: { status: next, cancelledAt: new Date(), cancelReason: reason } });
    await AuditService.record({
      clinicId: actor.clinicId,
      actorId: actor.userId,
      module: "ficha",
      action: "exam_order_cancelled",
      entityType: "patient",
      entityId: o.patientId,
      summary: `Anuló la orden de examen N.º ${o.number} (motivo: ${reason})`,
    });
    return this.get(actor.clinicId, o.id);
  },
};
