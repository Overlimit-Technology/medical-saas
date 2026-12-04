import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { ConsentError } from "@/server/consents/ConsentRequestService";

/** PA04 · Quien gestiona consentimientos: administración, recepción (Agenda o Pacientes) y personal clínico. */
export async function consentStaffSession() {
  const session = await requireClinicSession();
  requireRole(session, ["ADMIN"], ["AGENDA", "PATIENTS", "CLINICAL_VISITS"]);
  return session;
}

export function consentFail(error: unknown, fallback: string) {
  if (error instanceof ConsentError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  return apiError(error, fallback);
}

/** IP del cliente detrás del proxy (la primera de x-forwarded-for). */
export function clientIp(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || null;
}
