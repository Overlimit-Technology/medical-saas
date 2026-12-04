import { prisma } from "@/lib/prisma";
import { AuditService } from "@/server/audit/AuditService";

/** PA14 · Consentimiento para fotos clínicas (alcance PHOTOS). La firma a distancia y en tableta llega con PA04. */
export const PHOTOS_CONSENT_TEXT =
  "Autorizo a la clínica a tomar y guardar fotografías clínicas de mi tratamiento, solo para mi atención y seguimiento. " +
  "Las fotos se guardan en mi ficha de forma privada, no se publican ni se comparten sin mi autorización por escrito, " +
  "y puedo revocar esta autorización en cualquier momento (las fotos ya tomadas se conservan como parte de mi ficha clínica).";

export const PHOTO_CONSENT_CODE = "PHOTO_CONSENT_REQUIRED";
export const PHOTO_CONSENT_MESSAGE = "Falta el consentimiento del paciente para fotos clínicas. Regístralo antes de subir la foto.";

export async function hasPhotoConsent(clinicId: string, patientId: string) {
  const c = await prisma.patientConsent.findFirst({ where: { clinicId, patientId, scope: "PHOTOS", revokedAt: null }, select: { id: true } });
  return Boolean(c);
}

export async function activeConsents(clinicId: string, patientId: string) {
  const rows = await prisma.patientConsent.findMany({
    where: { clinicId, patientId, revokedAt: null },
    orderBy: { grantedAt: "desc" },
    select: { id: true, scope: true, signerName: true, grantedAt: true, templateId: true, documentId: true, signerRelation: true, textSnapshot: true },
  });
  // PA04: de la copia firmada solo sale el título (primera línea); el texto completo queda en el PDF archivado.
  return rows.map(({ textSnapshot, ...r }) => ({ ...r, title: r.scope === "PROCEDURE" ? textSnapshot.split("\n")[0] : null }));
}

/** Registra el consentimiento de fotos (de palabra o en papel, con quién lo da y su relación con el paciente). */
export async function recordPhotoConsent(input: { clinicId: string; patientId: string; signerName: string; relation?: string | null; actorId: string }) {
  const signer = input.signerName.trim().slice(0, 120);
  const relation = input.relation?.trim().slice(0, 60) || null;
  const existing = await prisma.patientConsent.findFirst({ where: { clinicId: input.clinicId, patientId: input.patientId, scope: "PHOTOS", revokedAt: null }, select: { id: true } });
  if (existing) return existing;
  const consent = await prisma.patientConsent.create({
    data: {
      clinicId: input.clinicId,
      patientId: input.patientId,
      scope: "PHOTOS",
      textSnapshot: PHOTOS_CONSENT_TEXT,
      signerName: relation ? `${signer} (${relation})` : signer,
      recordedById: input.actorId,
    },
    select: { id: true },
  });
  await AuditService.record({
    clinicId: input.clinicId,
    actorId: input.actorId,
    module: "ficha",
    action: "consent_photos_recorded",
    entityType: "patient",
    entityId: input.patientId,
    summary: `Registró el consentimiento para fotos clínicas (lo dio ${relation ? `${signer}, ${relation}` : signer})`,
  });
  return consent;
}
