import { prisma } from "@/lib/prisma";
import { AuditService } from "@/server/audit/AuditService";
import { decryptField, encryptField } from "@/server/security/fieldCrypto";
import { ensureClinicalKeyReady } from "@/server/security/clinicalCanary";
import { validateImagingFile } from "@/server/imaging/fileSignature";
import { stripImageMetadata } from "@/server/imaging/stripMetadata";
import { getImagingFile, putImagingFile } from "@/server/imaging/imagingStorage";
import { StorageService } from "@/server/storage/StorageService";
import { readDiff, type FieldDiff } from "@/server/clinical/ClinicalVersions";

/**
 * PA03 · Lectura del historial de cambios (versiones, anexos y adjuntos) y alta de anexos y adjuntos.
 * Solo para el personal clínico: las rutas exigen permiso clínico y el PIN, y registran el acceso.
 */

export class ClinicalHistoryError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export const MAX_ADDENDUM_CHARS = 8000;

async function names(ids: string[]) {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (!unique.length) return new Map<string, string>();
  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } });
  return new Map(users.map((u) => [u.id, `${u.profile?.firstName ?? ""} ${u.profile?.lastName ?? ""}`.trim() || u.email]));
}

/** Una atención está cerrada si tiene contenido final y ya no le queda borrador. */
async function visitState(visitId: string) {
  const [finals, drafts] = await Promise.all([
    prisma.observation.count({ where: { clinicalVisitId: visitId, status: "FINAL" } }),
    prisma.observation.count({ where: { clinicalVisitId: visitId, status: "PRELIMINARY" } }),
  ]);
  return { closed: finals > 0 && drafts === 0 };
}

export async function visitOf(clinicId: string, visitId: string) {
  const visit = await prisma.clinicalVisit.findFirst({ where: { id: visitId, clinicId }, select: { id: true, patientId: true, doctorId: true, startedAt: true, attentionSnapshot: true } });
  if (!visit) throw new ClinicalHistoryError("Atención no encontrada.", 404);
  return visit;
}

export type HistoryEntry =
  | { type: "version"; id: string; at: string; author: string; recordType: string; recordLabel: string; version: number; fields: FieldDiff; visitId: string | null }
  | { type: "addendum"; id: string; at: string; author: string; visitId: string; recordLabel: string; text: string }
  | { type: "attachment"; id: string; at: string; author: string; visitId: string; recordLabel: string; name: string; mimeType: string; sizeBytes: number; url: string };

export const ClinicalHistoryService = {
  /** Historial completo del paciente, del más reciente al más antiguo. Descifra solo lo que se va a mostrar. */
  async history(clinicId: string, patientId: string): Promise<HistoryEntry[]> {
    const [versions, addenda, attachments] = await Promise.all([
      prisma.clinicalRecordVersion.findMany({ where: { clinicId, patientId }, orderBy: { updatedAt: "desc" }, take: 300 }),
      prisma.clinicalAddendum.findMany({ where: { clinicId, patientId }, orderBy: { createdAt: "desc" }, take: 200 }),
      prisma.clinicalAttachment.findMany({ where: { clinicId, patientId, deletedAt: null }, orderBy: { createdAt: "desc" }, take: 200 }),
    ]);
    const visitIds = new Set<string>([
      ...versions.filter((v) => v.recordType === "consultation").map((v) => v.recordId),
      ...addenda.map((a) => a.visitId),
      ...attachments.map((a) => a.visitId),
    ]);
    const recordIds = versions.filter((v) => v.recordType === "template_record").map((v) => v.recordId);
    const [visits, records, who] = await Promise.all([
      prisma.clinicalVisit.findMany({ where: { id: { in: Array.from(visitIds) }, clinicId }, select: { id: true, startedAt: true, attentionSnapshot: true } }),
      recordIds.length ? prisma.clinicalRecord.findMany({ where: { id: { in: recordIds }, clinicId }, select: { id: true, template: { select: { name: true } } } }) : [],
      names([...versions.map((v) => v.authorId ?? ""), ...addenda.map((a) => a.authorId), ...attachments.map((a) => a.uploadedById)]),
    ]);
    const visitLabel = new Map(
      visits.map((v) => {
        const snap = v.attentionSnapshot as { label?: string; name?: string } | null;
        const date = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "medium" }).format(v.startedAt);
        return [v.id, `Atención del ${date}${snap?.label || snap?.name ? ` · ${snap.label ?? snap.name}` : ""}`];
      }),
    );
    const recordLabel = new Map(records.map((r) => [r.id, `Ficha «${r.template?.name ?? "sin plantilla"}»`]));
    const out: HistoryEntry[] = [
      ...versions.map((v) => ({
        type: "version" as const,
        id: v.id,
        at: v.updatedAt.toISOString(),
        author: who.get(v.authorId ?? "") ?? "Sin autor",
        recordType: v.recordType,
        recordLabel:
          v.recordType === "consultation" ? visitLabel.get(v.recordId) ?? "Atención" : v.recordType === "background" ? "Antecedentes" : recordLabel.get(v.recordId) ?? "Ficha",
        version: v.version,
        fields: readDiff(v.diff),
        visitId: v.recordType === "consultation" ? v.recordId : null,
      })),
      ...addenda.map((a) => ({
        type: "addendum" as const,
        id: a.id,
        at: a.createdAt.toISOString(),
        author: who.get(a.authorId) ?? "Sin autor",
        visitId: a.visitId,
        recordLabel: visitLabel.get(a.visitId) ?? "Atención",
        text: decryptField(a.text),
      })),
      ...attachments.map((a) => ({
        type: "attachment" as const,
        id: a.id,
        at: a.createdAt.toISOString(),
        author: who.get(a.uploadedById) ?? "Sin autor",
        visitId: a.visitId,
        recordLabel: visitLabel.get(a.visitId) ?? "Atención",
        name: a.name,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        url: `/api/clinical-visits/${a.visitId}/attachments/${a.id}/file`,
      })),
    ];
    return out.sort((x, y) => y.at.localeCompare(x.at));
  },

  /** Atenciones cerradas del paciente (para elegir a cuál agregar un anexo). */
  async closedVisits(clinicId: string, patientId: string) {
    const visits = await prisma.clinicalVisit.findMany({ where: { clinicId, patientId }, orderBy: { startedAt: "desc" }, take: 50, select: { id: true, startedAt: true, attentionSnapshot: true } });
    const states = await Promise.all(visits.map((v) => visitState(v.id)));
    return visits
      .filter((_, i) => states[i].closed)
      .map((v) => {
        const snap = v.attentionSnapshot as { label?: string; name?: string } | null;
        return { id: v.id, startedAt: v.startedAt.toISOString(), label: snap?.label ?? snap?.name ?? "Atención" };
      });
  },

  /** Anexo a una atención cerrada: la corrección queda aparte y lo cerrado no cambia. */
  async addAddendum(input: { clinicId: string; visitId: string; authorId: string; text: string }) {
    await ensureClinicalKeyReady();
    const text = input.text.trim();
    if (text.length < 3) throw new ClinicalHistoryError("Escribe la corrección o el dato que falta.");
    if (text.length > MAX_ADDENDUM_CHARS) throw new ClinicalHistoryError(`El anexo puede tener hasta ${MAX_ADDENDUM_CHARS} caracteres.`);
    const visit = await visitOf(input.clinicId, input.visitId);
    if (!(await visitState(visit.id)).closed) throw new ClinicalHistoryError("La atención sigue abierta: corrígela directamente en la consola.", 409);
    const row = await prisma.clinicalAddendum.create({
      data: { clinicId: input.clinicId, patientId: visit.patientId, visitId: visit.id, authorId: input.authorId, text: encryptField(text) },
      select: { id: true, createdAt: true },
    });
    await AuditService.record({
      clinicId: input.clinicId,
      actorId: input.authorId,
      module: "ficha",
      action: "clinical_addendum_added",
      entityType: "patient",
      entityId: visit.patientId,
      summary: "Agregó un anexo a una atención cerrada",
      security: true,
    });
    return { id: row.id, createdAt: row.createdAt.toISOString(), patientId: visit.patientId };
  },

  /** Adjunta un PDF o imagen a la atención (almacenamiento privado, descuenta espacio de la sede). */
  async addAttachment(input: { clinicId: string; visitId: string; uploadedById: string; uploaderRole: string; name: string; buffer: Buffer }) {
    const visit = await visitOf(input.clinicId, input.visitId);
    const check = validateImagingFile(input.buffer);
    if (!check.ok) throw new ClinicalHistoryError(check.error, check.status);
    const buffer = stripImageMetadata(input.buffer, check.type.mime).buffer;
    const reservation = await StorageService.reserve({ clinicId: input.clinicId, category: "ATTACHMENT", sizeBytes: buffer.length, patientId: visit.patientId, uploadedById: input.uploadedById });
    let stored: Awaited<ReturnType<typeof putImagingFile>>;
    try {
      stored = await putImagingFile({ buffer, type: check.type, clinicId: input.clinicId, patientId: visit.patientId });
    } catch (error) {
      await StorageService.release(reservation);
      throw error;
    }
    const name = (input.name.trim() || (check.type.mime === "application/pdf" ? "Examen" : "Imagen")).slice(0, 120);
    const row = await prisma.clinicalAttachment.create({
      data: {
        clinicId: input.clinicId,
        patientId: visit.patientId,
        visitId: visit.id,
        name,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes,
        storageKey: stored.storageKey,
        storageProvider: stored.storageProvider,
        uploadedById: input.uploadedById,
      },
      select: { id: true, createdAt: true },
    });
    await StorageService.commit(reservation, { ...stored, ownerType: "ClinicalAttachment", ownerId: row.id }, { userId: input.uploadedById, role: input.uploaderRole });
    await AuditService.record({
      clinicId: input.clinicId,
      actorId: input.uploadedById,
      module: "ficha",
      action: "clinical_attachment_added",
      entityType: "patient",
      entityId: visit.patientId,
      summary: `Adjuntó «${name}» a una atención`,
    });
    return { id: row.id, name, mimeType: stored.mimeType, sizeBytes: stored.sizeBytes, createdAt: row.createdAt.toISOString(), patientId: visit.patientId };
  },

  async listAttachments(clinicId: string, visitId: string) {
    const visit = await visitOf(clinicId, visitId);
    const rows = await prisma.clinicalAttachment.findMany({ where: { clinicId, visitId, deletedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, mimeType: true, sizeBytes: true, createdAt: true } });
    return {
      patientId: visit.patientId,
      items: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), url: `/api/clinical-visits/${visitId}/attachments/${r.id}/file` })),
    };
  },

  async attachmentFile(clinicId: string, visitId: string, attachmentId: string) {
    const row = await prisma.clinicalAttachment.findFirst({ where: { id: attachmentId, visitId, clinicId, deletedAt: null } });
    if (!row) throw new ClinicalHistoryError("Adjunto no encontrado.", 404);
    const buffer = await getImagingFile(row);
    return { buffer, mime: row.mimeType, name: row.name, patientId: row.patientId };
  },
};
