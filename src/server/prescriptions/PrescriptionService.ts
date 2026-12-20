import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatChile } from "@/lib/chileTime";
import { formatRun } from "@/lib/run";
import { fillBlocks, parseTemplateHtml, type Block } from "@/lib/documents/documentTemplate";
import { canIssue, normalizeItems, prescriptionTable, prescriptionText, splitAtVariable, type PrescriptionItem } from "@/lib/prescriptions/prescription";
import { queryTerms, rankMedications, SALE_CONDITION_LABEL, type SaleCondition } from "@/lib/prescriptions/vademecum";
import { decryptField, encryptField } from "@/server/security/fieldCrypto";
import { renderDocumentPdf, type SignerInput } from "@/server/documents/documentPdf";
import { documentContext, imageBytes, savePatientDocument } from "@/server/documents/PatientDocumentsService";
import { AuditService } from "@/server/audit/AuditService";

/**
 * 4.1 · Receta estructurada desde la consulta: borrador por cita y profesional, emisión en PDF con la plantilla
 * PRESCRIPTION de la sede ({{consulta.receta}} = tabla de medicamentos), guardada como documento del paciente y
 * visible en el portal. Las recetas retenidas y cheque no se emiten (requieren el formulario oficial).
 */
export class PrescriptionError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "PrescriptionError";
  }
}

export type PrescriptionActor = { clinicId: string; userId: string; role: string };

const readItems = (enc: string | null): PrescriptionItem[] => {
  if (!enc) return [];
  try {
    return normalizeItems(JSON.parse(decryptField(enc)));
  } catch {
    return [];
  }
};

async function appointmentFor(actor: PrescriptionActor, appointmentId: string) {
  const a = await prisma.appointment.findFirst({ where: { id: appointmentId, clinicId: actor.clinicId }, select: { id: true, patientId: true, doctorId: true } });
  if (!a || !a.patientId) throw new PrescriptionError("Cita no encontrada.", 404);
  // Solo el profesional de la cita receta (igual que la consulta).
  if (actor.role !== "DOCTOR" || a.doctorId !== actor.userId) throw new PrescriptionError("Acceso denegado.", 403);
  return { ...a, patientId: a.patientId };
}

const view = (p: { id: string; status: string; number: number | null; items: string; generalIndications: string | null; documentId: string | null; issuedAt: Date | null; updatedAt: Date }) => ({
  id: p.id,
  status: p.status,
  number: p.number,
  items: readItems(p.items),
  generalIndications: p.generalIndications ? decryptField(p.generalIndications) : "",
  documentId: p.documentId,
  issuedAt: p.issuedAt?.toISOString() ?? null,
  updatedAt: p.updatedAt.toISOString(),
});

async function prescriptionTemplate(clinicId: string, doctorId: string) {
  return prisma.formTemplate.findFirst({
    where: { clinicId, templateType: "PRESCRIPTION", isActive: true, body: { not: null }, OR: [{ ownerDoctorId: doctorId }, { ownerDoctorId: null }] },
    orderBy: [{ ownerDoctorId: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
    select: { id: true, name: true, body: true, version: true, includeLogo: true },
  });
}

const textBlock = (text: string, bold = false): Block => ({ kind: "p", align: "left", runs: [{ text, bold, italic: false }] });

/** Diagnóstico escrito en la consulta (sección «diagnosis», guardada como Observation cifrada). */
async function consultationDiagnosis(clinicId: string, appointmentId: string): Promise<string | null> {
  const visit = await prisma.clinicalVisit.findFirst({ where: { clinicId, appointmentId }, select: { id: true }, orderBy: { createdAt: "desc" } }).catch(() => null);
  if (!visit) return null;
  const obs = await prisma.observation
    .findFirst({ where: { clinicalVisitId: visit.id, code: "diagnosis" }, orderBy: { updatedAt: "desc" }, select: { valueString: true } })
    .catch(() => null);
  const v = obs?.valueString ? decryptField(obs.valueString) : "";
  return v.trim() || null;
}

export const PrescriptionService = {
  // ── Vademécum ──────────────────────────────────────────────────────────────────────────────────────────────────
  async search(q: string, limit = 15) {
    const terms = queryTerms(q);
    if (!terms.length) return [];
    const rows = await prisma.medication.findMany({
      where: { active: true, AND: terms.map((t) => ({ searchText: { contains: t } })) },
      take: 80,
      select: { id: true, brandName: true, activeIngredient: true, form: true, strength: true, saleCondition: true, ispRegistry: true },
    });
    return rankMedications(rows, q)
      .slice(0, limit)
      .map((m) => ({ ...m, saleConditionLabel: SALE_CONDITION_LABEL[m.saleCondition as SaleCondition] ?? "Sin dato" }));
  },

  async catalogInfo() {
    const [last, count] = await Promise.all([
      prisma.medicationCatalogImport.findFirst({ orderBy: { importedAt: "desc" }, select: { sourceDate: true, importedAt: true } }),
      prisma.medication.count({ where: { active: true } }),
    ]);
    return { count, updatedAt: (last?.sourceDate ?? last?.importedAt)?.toISOString() ?? null };
  },

  // ── Borrador e historial de la cita ────────────────────────────────────────────────────────────────────────────
  async forAppointment(actor: PrescriptionActor, appointmentId: string) {
    const a = await appointmentFor(actor, appointmentId);
    const rows = await prisma.prescription.findMany({ where: { clinicId: actor.clinicId, appointmentId: a.id, doctorId: actor.userId }, orderBy: { createdAt: "asc" } });
    const draft = rows.find((r) => r.status === "DRAFT") ?? null;
    return { patientId: a.patientId, draft: draft ? view(draft) : null, issued: rows.filter((r) => r.status === "ISSUED").map(view) };
  },

  async saveDraft(actor: PrescriptionActor, appointmentId: string, input: { items: unknown; generalIndications?: string | null }) {
    const a = await appointmentFor(actor, appointmentId);
    const items = normalizeItems(input.items);
    const data = { items: encryptField(JSON.stringify(items)), generalIndications: input.generalIndications?.trim() ? encryptField(input.generalIndications.trim().slice(0, 4000)) : null };
    const existing = await prisma.prescription.findFirst({ where: { clinicId: actor.clinicId, appointmentId: a.id, doctorId: actor.userId, status: "DRAFT" }, select: { id: true } });
    const row = existing
      ? await prisma.prescription.update({ where: { id: existing.id }, data })
      : await prisma.prescription.create({ data: { ...data, clinicId: actor.clinicId, patientId: a.patientId, appointmentId: a.id, doctorId: actor.userId } });
    return view(row);
  },

  /** Emite la receta: PDF con la plantilla de la sede, documento del paciente (visible en el portal) y correlativo. */
  async issue(actor: PrescriptionActor, appointmentId: string) {
    const a = await appointmentFor(actor, appointmentId);
    const draft = await prisma.prescription.findFirst({ where: { clinicId: actor.clinicId, appointmentId: a.id, doctorId: actor.userId, status: "DRAFT" } });
    if (!draft) throw new PrescriptionError("No hay una receta en borrador para emitir.", 409);
    const items = readItems(draft.items);
    const check = canIssue(items);
    if (!check.ok) throw new PrescriptionError(check.reason, 409);
    const indications = draft.generalIndications ? decryptField(draft.generalIndications) : "";

    const template = await prescriptionTemplate(actor.clinicId, actor.userId);
    const ctx = await documentContext({ clinicId: actor.clinicId, patientId: a.patientId, appointmentId: a.id, actor: { userId: actor.userId, role: "DOCTOR" }, includeLogo: template?.includeLogo ?? true });
    const diagnosis = await consultationDiagnosis(actor.clinicId, a.id);
    const values = { ...ctx.values, "consulta.receta": prescriptionText(items), "consulta.indicaciones": indications || null, "consulta.diagnostico": diagnosis };

    let before: Block[];
    let after: Block[] = [];
    let missing: string[] = [];
    if (template?.body) {
      const split = splitAtVariable(parseTemplateHtml(template.body), "consulta.receta");
      const top = fillBlocks(split.before, values);
      const bottom = fillBlocks(split.after, values);
      before = top.blocks;
      after = bottom.blocks;
      missing = Array.from(new Set([...top.missing, ...bottom.missing]));
      // Sin {{consulta.indicaciones}} en la plantilla, las indicaciones van igual bajo la tabla.
      if (indications && !template.body.includes("consulta.indicaciones")) after.unshift(textBlock("Indicaciones", true), ...indications.split("\n").map((l) => textBlock(l)));
    } else {
      const p = ctx.patient;
      before = [
        textBlock(`Paciente: ${p.firstName} ${p.lastName}`.trim() + (p.run ? ` · RUT ${formatRun(p.run)}` : "")),
        ...(ctx.values["paciente.edad"] ? [textBlock(`Edad: ${ctx.values["paciente.edad"]}`)] : []),
        ...(diagnosis ? [textBlock(`Diagnóstico: ${diagnosis}`)] : []),
      ];
      if (indications) after = [textBlock("Indicaciones", true), ...indications.split("\n").map((l) => textBlock(l))];
    }

    const number = await prisma.$transaction(async (tx) => {
      const last = await tx.prescription.aggregate({ where: { clinicId: actor.clinicId }, _max: { number: true } });
      const n = (last._max.number ?? 0) + 1;
      const claimed = await tx.prescription.updateMany({ where: { id: draft.id, status: "DRAFT" }, data: { status: "ISSUING", number: n } });
      if (!claimed.count) throw new PrescriptionError("Esta receta ya se está emitiendo.", 409);
      return n;
    });

    try {
      const pro = ctx.professional;
      const signer: SignerInput | null = pro.name
        ? { name: pro.name, detail: [pro.specialty, pro.rut ? `RUT ${formatRun(pro.rut)}` : null].filter(Boolean).join(" · ") || null, signature: await imageBytes(pro.signatureUrl) }
        : null;
      const pdf = renderDocumentPdf({
        letterhead: ctx.letterhead,
        title: `${template?.name ?? "Receta"} · N.º ${number}`,
        blocks: before,
        table: prescriptionTable(items),
        after,
        signer,
        issuedLabel: `Emitida el ${formatChile(ctx.now, "date")}`,
      });
      const doc = await savePatientDocument({
        clinicId: actor.clinicId,
        patientId: a.patientId,
        pdf,
        title: `Receta N.º ${number}`,
        templateId: template?.id ?? null,
        templateVersion: template?.version ?? null,
        templateType: "PRESCRIPTION",
        status: "ISSUED",
        appointmentId: a.id,
        missingFields: missing,
        actor: { userId: actor.userId, role: actor.role },
        category: "PRESCRIPTION",
      });
      // Queda en el portal del paciente (Documentos).
      await prisma.patientDocument.update({ where: { id: doc.id }, data: { portalVisible: true, sentVia: ["portal"] } });
      const issued = await prisma.prescription.update({ where: { id: draft.id }, data: { status: "ISSUED", documentId: doc.id, issuedAt: new Date() } });
      await AuditService.record({
        clinicId: actor.clinicId,
        actorId: actor.userId,
        module: "ficha",
        action: "prescription_issued",
        entityType: "patient",
        entityId: a.patientId,
        summary: `Emitió la receta N.º ${number} (${items.length} medicamento${items.length === 1 ? "" : "s"}) y quedó en el portal del paciente`,
      });
      return { prescription: view(issued), documentId: doc.id, missing };
    } catch (e) {
      // Si falla el PDF o el guardado, la receta vuelve a borrador (el número queda libre para el siguiente intento).
      await prisma.prescription.update({ where: { id: draft.id }, data: { status: "DRAFT", number: null } }).catch(() => undefined);
      throw e;
    }
  },

  // ── Recetas frecuentes del profesional ─────────────────────────────────────────────────────────────────────────
  async favorites(actor: PrescriptionActor) {
    const rows = await prisma.prescriptionFavorite.findMany({ where: { clinicId: actor.clinicId, doctorId: actor.userId }, orderBy: { name: "asc" } });
    return rows.map((r) => ({ id: r.id, name: r.name, items: normalizeItems(r.items) }));
  },

  async saveFavorite(actor: PrescriptionActor, input: { name: string; items: unknown }) {
    if (actor.role !== "DOCTOR") throw new PrescriptionError("Acceso denegado.", 403);
    const name = input.name.replace(/\s+/g, " ").trim().slice(0, 80);
    if (!name) throw new PrescriptionError("Ponle un nombre a la receta frecuente.");
    // Sin datos del paciente: solo fármacos y posología.
    const items = normalizeItems(input.items).map((i) => ({ ...i, instructions: i.instructions }));
    if (!items.length) throw new PrescriptionError("La receta frecuente necesita al menos un medicamento.");
    const count = await prisma.prescriptionFavorite.count({ where: { clinicId: actor.clinicId, doctorId: actor.userId } });
    if (count >= 50) throw new PrescriptionError("Puedes guardar hasta 50 recetas frecuentes.", 409);
    const row = await prisma.prescriptionFavorite.upsert({
      where: { clinicId_doctorId_name: { clinicId: actor.clinicId, doctorId: actor.userId, name } },
      create: { clinicId: actor.clinicId, doctorId: actor.userId, name, items: items as unknown as Prisma.InputJsonValue },
      update: { items: items as unknown as Prisma.InputJsonValue },
    });
    return { id: row.id, name: row.name, items };
  },

  async deleteFavorite(actor: PrescriptionActor, id: string) {
    await prisma.prescriptionFavorite.deleteMany({ where: { id, clinicId: actor.clinicId, doctorId: actor.userId } });
  },
};
