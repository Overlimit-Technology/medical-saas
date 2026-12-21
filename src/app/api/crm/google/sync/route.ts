import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { GoogleApiError } from "@/server/crm/google/googleApi";
import { GoogleReputationService, ReputationError } from "@/server/crm/google/GoogleReputationService";

export const dynamic = "force-dynamic";

const fail = (error: unknown, fallback: string) =>
  error instanceof ReputationError || error instanceof GoogleApiError ? NextResponse.json({ ok: false, error: error.message }, { status: error.status >= 400 ? error.status : 400 }) : apiError(error, fallback);

async function admin() {
  const session = await requireClinicSession();
  requireRole(session, ["ADMIN"]);
  return session;
}

/** XC07 · «Sincronizar ahora». Solo ADMIN. */
export async function POST() {
  try {
    const session = await admin();
    const summary = await GoogleReputationService.sync(session.clinicId);
    return NextResponse.json({ ok: true, summary });
  } catch (error) {
    return fail(error, "No se pudo sincronizar con Google.");
  }
}
