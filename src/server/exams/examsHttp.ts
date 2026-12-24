import { NextResponse } from "next/server";
import { canSeeClinical } from "@/lib/navigation";
import { requireClinicSession } from "@/server/auth/requireSession";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";
import { requireCareAccess } from "@/server/clinical/CareAccess";
import { prisma } from "@/lib/prisma";
import { StorageFullError, storageFullBody } from "@/server/storage/StorageService";
import { ExamError } from "./ExamOrdersService";

/**
 * GC04 · Las órdenes y resultados de exámenes son clínicos: solo personal clínico, con el PIN de la ficha y de alguien a
 * quien atiende. Cada ruta dice de quién es lo que abre; «catalog» es para listas sin datos de pacientes.
 */
export async function examSession(of: { patientId: string } | { orderId: string } | "catalog") {
  const session = await requireClinicSession();
  if (!canSeeClinical(session)) throw new Error("Acceso denegado.");
  await requireClinicalUnlock(session);
  if (of !== "catalog") {
    const patientId = "patientId" in of ? of.patientId : (await prisma.examOrder.findFirst({ where: { id: of.orderId, clinicId: session.clinicId }, select: { patientId: true } }))?.patientId;
    // Una orden que no existe la rechaza el servicio con su propio mensaje.
    if (patientId) await requireCareAccess(session, patientId);
  }
  return session;
}

export function examFail(error: unknown, fallback: string) {
  if (error instanceof ExamError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  if (error instanceof StorageFullError) return NextResponse.json(storageFullBody(error), { status: error.status });
  return clinicalError(error, fallback);
}

export async function logExamAccess(
  session: { clinicId: string; userId: string },
  patientId: string,
  action: "VIEW" | "EDIT",
  resourceId: string | null,
  req: Request,
) {
  await ClinicalAccessService.log({ clinicId: session.clinicId, patientId, userId: session.userId, action, resource: "exam_orders", resourceId, req });
}
