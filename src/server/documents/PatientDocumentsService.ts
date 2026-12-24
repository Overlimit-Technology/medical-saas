import type { TemplateType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatRun } from "@/lib/run";
import { formatChile, formatChileTime } from "@/lib/chileTime";
import { DOCUMENT_TYPE_META, fillBlocks, parseTemplateHtml, type DocumentTemplateType } from "@/lib/documents/documentTemplate";
import { renderDocumentPdf, type LetterheadInput, type SignerInput } from "@/server/documents/documentPdf";
import { getImagingFile, putImagingFile } from "@/server/imaging/imagingStorage";
import { StorageService } from "@/server/storage/StorageService";
import { AuditService } from "@/server/audit/AuditService";
import { deliverEmail } from "@/server/notifications/mailer";
import { AUTHOR_AREA, reservedFor } from "@/server/clinical/CareAccess";
import { reservedText } from "@/lib/clinical/careReasons";

/**
 * PA07 · Documentos del paciente generados desde una plantilla: vista previa, emisión (PDF privado en Documentos,
 * con la versión de la plantilla), lista, archivo y envío (correo con el PDF adjunto o publicarlo en el portal).
 *
 * Acceso: los tipos clínicos (informe, receta, orden, consentimiento) solo para personal clínico; el resto para
 * quien puede editar pacientes. Las rutas lo revisan con `canUse`.
 */

export class DocumentError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export type DocumentActor = { userId: string; role: string; clinical: boolean };

export const isClinicalType = (t: TemplateType) => DOCUMENT_TYPE_META[t as DocumentTemplateType]?.clinical ?? true;
const typeLabel = (t: TemplateType) => DOCUMENT_TYPE_META[t as DocumentTemplateType]?.label ?? "Documento";

/** Fechas guardadas como día (sin hora): se leen en UTC para no correrse un día. */
const longDate = (d: Date, utc = false) => new Intl.DateTimeFormat("es-CL", { timeZone: utc ? "UTC" : "America/Santiago", day: "numeric", month: "long", year: "numeric" }).format(d);
const clp = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;

function age(birth: Date, now: Date) {
  let years = now.getUTCFullYear() - birth.getUTCFullYear();
  const m = now.getUTCMonth() - birth.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < birth.getUTCDate())) years--;
  return years >= 0 ? `${years} ${years === 1 ? "año" : "años"}` : null;
}

/** Descarga una imagen (logo o firma). Si falla, el PDF sale sin ella. */
export async function imageBytes(src: string | null | undefined): Promise<Buffer | null> {
  if (!src) return null;
  try {
    if (src.startsWith("data:")) {
      const comma = src.indexOf(",");
      return comma > 0 ? Buffer.from(src.slice(comma + 1), "base64") : null;
    }
    if (!/^https:\/\//.test(src)) return null;
    const res = await fetch(src, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length <= 3 * 1024 * 1024 ? buf : null;
  } catch {
    return null;
  }
}

async function template(clinicId: string, templateId: string) {
  const t = await prisma.formTemplate.findFirst({ where: { id: templateId, clinicId, isActive: true }, select: { id: true, name: true, body: true, version: true, templateType: true, includeLogo: true, ownerDoctorId: true } });
  if (!t || !t.body) throw new DocumentError("Plantilla no encontrada.", 404);
  return t;
}

function canUse(actor: DocumentActor, type: TemplateType) {
  return !isClinicalType(type) || actor.clinical;
}

type BuildInput = { clinicId: string; patientId: string; templateId: string; appointmentId?: string | null; treatmentPlanId?: string | null; actor: DocumentActor };

/**
 * Datos automáticos y membrete para un paciente (los usan los documentos de PA07 y los consentimientos de PA04).
 * Revisa que la cita y el tratamiento sean de ese paciente y de esa sede.
 */
export async function documentContext(input: {
  clinicId: string;
  patientId: string;
  appointmentId?: string | null;
  treatmentPlanId?: string | null;
  actor: { userId: string; role: string };
  includeLogo: boolean;
}) {
  const [patient, clinic, appointment, plan] = await Promise.all([
    prisma.patient.findFirst({ where: { id: input.patientId, clinicId: input.clinicId }, select: { id: true, firstName: true, lastName: true, run: true, birthDate: true, phone: true, email: true, address: true, city: true } }),
    prisma.clinic.findUnique({ where: { id: input.clinicId }, select: { name: true, address: true, phone: true, email: true, logo: true, settings: { select: { logoBase64: true, brandColor: true } } } }),
    input.appointmentId
      ? prisma.appointment.findFirst({ where: { id: input.appointmentId, clinicId: input.clinicId, patientId: input.patientId }, select: { id: true, startAt: true, doctorId: true } })
      : null,
    input.treatmentPlanId
      ? prisma.treatmentPlan.findFirst({ where: { id: input.treatmentPlanId, clinicId: input.clinicId, patientId: input.patientId }, select: { id: true, name: true, treatments: { orderBy: { position: "asc" }, select: { treatment: { select: { name: true, price: true } } } } } })
      : null,
  ]);
  if (!patient || !clinic) throw new DocumentError("Paciente no encontrado.", 404);
  if (input.appointmentId && !appointment) throw new DocumentError("La cita no es de este paciente.", 400);
  if (input.treatmentPlanId && !plan) throw new DocumentError("El tratamiento no es de este paciente.", 400);

  // Profesional: quien emite si atiende; si no, el de la cita.
  const professionalId = input.actor.role === "DOCTOR" ? input.actor.userId : appointment?.doctorId ?? null;
  const professional = professionalId
    ? await prisma.user.findFirst({
        where: { id: professionalId },
        select: { id: true, role: true, profile: { select: { firstName: true, lastName: true, rut: true, signatureUrl: true } }, doctorProfile: { select: { rut: true, specialty: true, profession: { select: { name: true } } } } },
      })
    : null;
  const proName = professional?.profile ? `${professional.profile.firstName} ${professional.profile.lastName}`.trim() : null;
  const proRut = professional?.doctorProfile?.rut ?? professional?.profile?.rut ?? null;
  const proSpecialty = professional?.doctorProfile?.specialty || professional?.doctorProfile?.profession?.name || null;

  const now = new Date();
  const total = plan ? plan.treatments.reduce((sum, x) => sum + Number(x.treatment.price), 0) : null;
  const values: Record<string, string | null> = {
    "paciente.nombre": `${patient.firstName} ${patient.lastName}`.trim(),
    "paciente.rut": patient.run ? formatRun(patient.run) : null,
    "paciente.fecha_nacimiento": patient.birthDate ? longDate(patient.birthDate, true) : null,
    "paciente.edad": patient.birthDate ? age(patient.birthDate, now) : null,
    "paciente.telefono": patient.phone,
    "paciente.correo": patient.email,
    "paciente.direccion": [patient.address, patient.city].filter(Boolean).join(", ") || null,
    "profesional.nombre": proName,
    "profesional.rut": proRut ? formatRun(proRut) : null,
    "profesional.especialidad": proSpecialty,
    "sede.nombre": clinic.name,
    "sede.direccion": clinic.address,
    "sede.telefono": clinic.phone,
    "sede.correo": clinic.email,
    fecha: longDate(now),
    "cita.fecha": appointment ? longDate(appointment.startAt) : null,
    "cita.hora": appointment ? formatChileTime(appointment.startAt) : null,
    "tratamiento.nombre": plan?.name ?? null,
    "tratamiento.detalle": plan?.treatments.length ? plan.treatments.map((x) => `${x.treatment.name}: ${clp(Number(x.treatment.price))}`).join("\n") : null,
    "tratamiento.total": total !== null && plan?.treatments.length ? clp(total) : null,
  };
  const logo = input.includeLogo ? await imageBytes(clinic.logo ?? clinic.settings?.logoBase64) : null;
  const letterhead: LetterheadInput = { name: clinic.name, address: clinic.address, phone: clinic.phone, email: clinic.email, brandColor: clinic.settings?.brandColor, logo };
  return { values, letterhead, patient, clinic, appointment, plan, professional: { id: professionalId, name: proName, rut: proRut, specialty: proSpecialty, signatureUrl: professional?.profile?.signatureUrl ?? null }, now };
}

/** Guarda un PDF como documento del paciente: reserva espacio, sube en privado, registra y confirma. */
export async function savePatientDocument(input: {
  clinicId: string;
  patientId: string;
  pdf: Buffer;
  title: string;
  templateId: string | null;
  templateVersion: number | null;
  templateType: TemplateType;
  status: string;
  appointmentId?: string | null;
  treatmentPlanId?: string | null;
  missingFields?: string[];
  actor: { userId: string; role: string };
  signedAt?: Date | null;
  /** GC04: EXAM_ORDER | EXAM_RESULT. 2.1: CHAT_ATTACHMENT (guardado desde la bandeja). */
  category?: string | null;
  /** Tipo del archivo si no es PDF (adjuntos de la bandeja: fotos, audios, documentos). */
  fileType?: { mime: string; ext: string };
}) {
  const reservation = await StorageService.reserve({ clinicId: input.clinicId, category: "DOCUMENT", sizeBytes: input.pdf.length, patientId: input.patientId, uploadedById: input.actor.userId });
  let stored: Awaited<ReturnType<typeof putImagingFile>>;
  try {
    stored = await putImagingFile({ buffer: input.pdf, type: input.fileType ?? { mime: "application/pdf", ext: "pdf" }, clinicId: input.clinicId, patientId: input.patientId });
  } catch (error) {
    await StorageService.release(reservation);
    throw error;
  }
  const row = await prisma.patientDocument.create({
    data: {
      clinicId: input.clinicId,
      patientId: input.patientId,
      templateId: input.templateId,
      templateVersion: input.templateVersion,
      templateType: input.templateType,
      title: input.title.slice(0, 160),
      status: input.status,
      clinical: isClinicalType(input.templateType),
      appointmentId: input.appointmentId ?? null,
      treatmentPlanId: input.treatmentPlanId ?? null,
      missingFields: input.missingFields ?? [],
      storageKey: stored.storageKey,
      storageProvider: stored.storageProvider,
      mimeType: stored.mimeType,
      sizeBytes: stored.sizeBytes,
      createdById: input.actor.userId,
      signedAt: input.signedAt ?? null,
      category: input.category ?? null,
    },
  });
  await StorageService.commit(reservation, { ...stored, ownerType: "PatientDocument", ownerId: row.id }, input.actor);
  return row;
}

async function build(input: BuildInput, draft: boolean) {
  const t = await template(input.clinicId, input.templateId);
  if (!canUse(input.actor, t.templateType)) throw new DocumentError("Acceso denegado.", 403);
  if (t.ownerDoctorId && t.ownerDoctorId !== input.actor.userId && input.actor.role !== "ADMIN") throw new DocumentError("Plantilla no encontrada.", 404);
  const ctx = await documentContext({ ...input, includeLogo: t.includeLogo });
  const { values, letterhead, appointment, plan, now } = ctx;
  const pro = ctx.professional;
  const { blocks, missing } = fillBlocks(parseTemplateHtml(t.body ?? ""), values);
  // La firma dibujada solo la pone el mismo profesional que emite (nunca la de otra persona).
  const signer: SignerInput | null = pro.name
    ? { name: pro.name, detail: [pro.specialty, pro.rut ? `RUT ${formatRun(pro.rut)}` : null].filter(Boolean).join(" · ") || null, signature: !draft && pro.id === input.actor.userId ? await imageBytes(pro.signatureUrl) : null }
    : null;
  const pdf = renderDocumentPdf({ letterhead, title: t.name, blocks, signer, draft, issuedLabel: `Emitido el ${formatChile(now, "date")}` });
  return { template: t, pdf, missing, appointmentId: appointment?.id ?? null, treatmentPlanId: plan?.id ?? null };
}

/**
 * Un informe de psicología o psiquiatría se reserva igual que la nota. Recetas y órdenes de examen no: quien atiende a la
 * persona necesita saber qué toma y qué exámenes tiene.
 */
const isReport = (row: { clinical: boolean; templateType: TemplateType }) => row.clinical && row.templateType === "REPORT";

function visibleTypes(actor: DocumentActor): { clinical?: boolean } {
  return actor.clinical ? {} : { clinical: false };
}

export const PatientDocumentsService = {
  canUse,

  /** Plantillas con texto que esta persona puede usar para emitir documentos. */
  async templates(clinicId: string, actor: DocumentActor) {
    const rows = await prisma.formTemplate.findMany({
      where: { clinicId, isActive: true, body: { not: null }, templateType: { not: "CONSENT" }, OR: [{ ownerDoctorId: null }, { ownerDoctorId: actor.userId }] },
      orderBy: { name: "asc" },
      select: { id: true, name: true, templateType: true, version: true },
    });
    return rows.filter((r) => canUse(actor, r.templateType)).map((r) => ({ ...r, typeLabel: typeLabel(r.templateType), clinical: isClinicalType(r.templateType) }));
  },

  /** Vista previa: el PDF marcado como borrador, sin guardar nada. */
  async preview(input: BuildInput) {
    const { pdf, missing } = await build(input, true);
    return { pdf, missing };
  },

  /** Emite el documento: guarda el PDF en privado (descuenta espacio) y queda en Documentos. */
  async create(input: BuildInput & { title?: string | null }) {
    const built = await build(input, false);
    const row = await savePatientDocument({
      clinicId: input.clinicId,
      patientId: input.patientId,
      pdf: built.pdf,
      title: input.title?.trim() || built.template.name,
      templateId: built.template.id,
      templateVersion: built.template.version,
      templateType: built.template.templateType,
      status: "ISSUED",
      appointmentId: built.appointmentId,
      treatmentPlanId: built.treatmentPlanId,
      missingFields: built.missing,
      actor: input.actor,
    });
    await AuditService.record({
      clinicId: input.clinicId,
      actorId: input.actor.userId,
      module: "ficha",
      action: "document_issued",
      entityType: "patient",
      entityId: input.patientId,
      summary: `Emitió «${row.title}» (${typeLabel(row.templateType)}, versión ${built.template.version} de la plantilla)`,
    });
    return { id: row.id, title: row.title, missing: built.missing };
  },

  async list(clinicId: string, patientId: string, actor: DocumentActor) {
    const rows = await prisma.patientDocument.findMany({
      where: { clinicId, patientId, deletedAt: null, ...visibleTypes(actor) },
      orderBy: { issuedAt: "desc" },
      take: 200,
      select: { id: true, title: true, templateType: true, templateVersion: true, status: true, clinical: true, category: true, issuedAt: true, sentAt: true, sentVia: true, portalVisible: true, missingFields: true, sizeBytes: true, createdById: true },
    });
    const ids = Array.from(new Set(rows.map((r) => r.createdById)));
    const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } }, ...AUTHOR_AREA } }) : [];
    const who = new Map(users.map((u) => [u.id, `${u.profile?.firstName ?? ""} ${u.profile?.lastName ?? ""}`.trim() || u.email]));
    const reserved = rows.some(isReport) ? await reservedFor({ clinicId, userId: actor.userId }, patientId) : null;
    const author = new Map(users.map((u) => [u.id, u]));
    return rows.map((r) => {
      const by = author.get(r.createdById);
      const area = reserved && by && isReport(r) ? reserved({ doctorId: by.id, doctor: by }) : null;
      return {
        ...r,
        title: area ? `Informe reservado de ${area}` : r.title,
        reserved: area ? reservedText(area) : null,
        typeLabel: typeLabel(r.templateType),
        issuedAt: r.issuedAt.toISOString(),
        sentAt: r.sentAt?.toISOString() ?? null,
        author: who.get(r.createdById) ?? "",
        url: `/api/patients/${patientId}/documents/${r.id}/file`,
      };
    });
  },

  async get(clinicId: string, patientId: string, id: string, actor: DocumentActor) {
    const row = await prisma.patientDocument.findFirst({ where: { id, clinicId, patientId, deletedAt: null } });
    if (!row) throw new DocumentError("Documento no encontrado.", 404);
    if (row.clinical && !actor.clinical) throw new DocumentError("Acceso denegado.", 403);
    if (isReport(row)) {
      const by = await prisma.user.findUnique({ where: { id: row.createdById }, select: { id: true, ...AUTHOR_AREA } });
      const area = by ? (await reservedFor({ clinicId, userId: actor.userId }, patientId))({ doctorId: by.id, doctor: by }) : null;
      if (area) throw new DocumentError(reservedText(area), 403);
    }
    return row;
  },

  async file(clinicId: string, patientId: string, id: string, actor: DocumentActor) {
    const row = await this.get(clinicId, patientId, id, actor);
    return { row, buffer: await getImagingFile(row) };
  },

  /** Envía el PDF por correo al paciente o lo publica en su portal. WhatsApp queda pendiente (ver progreso). */
  async share(input: { clinicId: string; patientId: string; id: string; via: "email" | "portal"; actor: DocumentActor }) {
    const row = await this.get(input.clinicId, input.patientId, input.id, input.actor);
    const patient = await prisma.patient.findFirst({ where: { id: input.patientId, clinicId: input.clinicId }, select: { firstName: true, email: true } });
    const clinic = await prisma.clinic.findUnique({ where: { id: input.clinicId }, select: { name: true } });
    if (!patient || !clinic) throw new DocumentError("Paciente no encontrado.", 404);
    if (input.via === "email") {
      if (!patient.email) throw new DocumentError("El paciente no tiene correo registrado.", 409);
      const buffer = await getImagingFile(row);
      const safeName = row.title.replace(/[^A-Za-z0-9À-ÿ _-]+/g, "").trim() || "documento";
      await deliverEmail({
        to: patient.email,
        subject: `${row.title} · ${clinic.name}`,
        text: `Hola ${patient.firstName}:\n\nTe enviamos «${row.title}» de ${clinic.name}. Lo encuentras adjunto en PDF.\n\nSaludos,\n${clinic.name}`,
        attachments: [{ filename: `${safeName}.pdf`, content: buffer, contentType: "application/pdf" }],
      });
    }
    const sentVia = Array.from(new Set([...row.sentVia, input.via]));
    await prisma.patientDocument.update({
      where: { id: row.id },
      data: { status: row.status === "SIGNED" ? "SIGNED" : "SENT", sentAt: new Date(), sentVia, ...(input.via === "portal" ? { portalVisible: true } : {}) },
    });
    await AuditService.record({
      clinicId: input.clinicId,
      actorId: input.actor.userId,
      module: "ficha",
      action: input.via === "email" ? "document_emailed" : "document_published_portal",
      entityType: "patient",
      entityId: input.patientId,
      summary: input.via === "email" ? `Envió «${row.title}» por correo al paciente` : `Publicó «${row.title}» en el portal del paciente`,
    });
    return { sentVia };
  },

  /** Quita un documento del portal (sigue en la ficha). */
  async unpublish(input: { clinicId: string; patientId: string; id: string; actor: DocumentActor }) {
    const row = await this.get(input.clinicId, input.patientId, input.id, input.actor);
    await prisma.patientDocument.update({ where: { id: row.id }, data: { portalVisible: false } });
  },

  /**
   * Gancho para la firma electrónica (PA05): reemplaza el PDF por el firmado y marca el documento como firmado.
   * Todavía no lo llama ninguna ruta (no hay proveedor de firma avanzada).
   */
  async attachSignedPdf(input: { clinicId: string; id: string; buffer: Buffer; signedById: string; provider: string; role: string }) {
    const row = await prisma.patientDocument.findFirst({ where: { id: input.id, clinicId: input.clinicId, deletedAt: null } });
    if (!row) throw new DocumentError("Documento no encontrado.", 404);
    const reservation = await StorageService.reserve({ clinicId: input.clinicId, category: "DOCUMENT", sizeBytes: input.buffer.length, patientId: row.patientId, uploadedById: input.signedById });
    const stored = await putImagingFile({ buffer: input.buffer, type: { mime: "application/pdf", ext: "pdf" }, clinicId: input.clinicId, patientId: row.patientId });
    await prisma.patientDocument.update({
      where: { id: row.id },
      data: { storageKey: stored.storageKey, storageProvider: stored.storageProvider, sizeBytes: stored.sizeBytes, status: "SIGNED", signedAt: new Date(), signedById: input.signedById, signatureProvider: input.provider },
    });
    await StorageService.commit(reservation, { ...stored, ownerType: "PatientDocument", ownerId: row.id }, { userId: input.signedById, role: input.role });
  },

  /** Documentos que el paciente ve en su portal. */
  async portalList(clinicId: string, patientId: string) {
    return prisma.patientDocument.findMany({
      where: { clinicId, patientId, portalVisible: true, deletedAt: null },
      orderBy: { issuedAt: "desc" },
      select: { id: true, title: true, templateType: true, issuedAt: true },
    });
  },

  async portalFile(clinicId: string, patientId: string, id: string) {
    const row = await prisma.patientDocument.findFirst({ where: { id, clinicId, patientId, portalVisible: true, deletedAt: null } });
    if (!row) throw new DocumentError("Documento no encontrado.", 404);
    return { row, buffer: await getImagingFile(row) };
  },
};
