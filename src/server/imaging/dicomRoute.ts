import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole, type SessionContext } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { requireFeature } from "@/server/plans/EntitlementsService";
import { canSeeClinical } from "@/lib/navigation";
import { DicomError } from "@/server/imaging/DicomService";
import { StorageFullError, storageFullBody } from "@/server/storage/StorageService";

/** PA18 · Permisos comunes: importar exige editar pacientes y el plan con DICOM; ver exige permiso clínico. */
export async function dicomWriter(): Promise<SessionContext> {
  const session = await requireClinicSession();
  requireRole(session, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]);
  requireAction(session, "PATIENTS", "edit");
  await requireFeature(session.clinicId, "dicom");
  return session;
}

export async function dicomReader(): Promise<SessionContext> {
  const session = await requireClinicSession();
  requireRole(session, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]);
  if (!canSeeClinical(session)) throw new DicomError("No tienes permiso para ver imágenes clínicas.", 403, "CLINICAL_FORBIDDEN");
  return session;
}

export function dicomError(error: unknown, fallback: string) {
  if (error instanceof DicomError) return NextResponse.json({ ok: false, error: error.message, code: error.code, ...error.extra }, { status: error.status });
  if (error instanceof StorageFullError) return NextResponse.json(storageFullBody(error), { status: error.status });
  return apiError(error, fallback);
}

export const actorOf = (s: SessionContext) => ({ userId: s.userId, clinicId: s.clinicId, role: s.role });
