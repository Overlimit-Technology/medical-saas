import { NextResponse } from "next/server";
import { PrescriptionError } from "@/lib/prescriptions/prescriptions";
import { examSession, examFail } from "@/server/exams/examsHttp";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";

/** F-006 · Las recetas son clínicas: mismo acceso que las órdenes de examen (personal clínico, PIN y atender a la persona). */
export const rxSession = examSession;

export function rxFail(error: unknown, fallback: string) {
  if (error instanceof PrescriptionError) {
    return NextResponse.json({ ok: false, error: error.message, code: error.code ?? null, warnings: error.warnings ?? null }, { status: error.status });
  }
  return examFail(error, fallback);
}

export async function logRxAccess(session: { clinicId: string; userId: string }, patientId: string, action: "VIEW" | "EDIT", resourceId: string | null, req: Request) {
  await ClinicalAccessService.log({ clinicId: session.clinicId, patientId, userId: session.userId, action, resource: "prescriptions", resourceId, req });
}
