import { NextResponse } from "next/server";
import { z } from "zod";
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

/** XC07 · Fichas de Google que administra la cuenta conectada. Solo ADMIN. */
export async function GET() {
  try {
    const session = await admin();
    return NextResponse.json({ ok: true, items: await GoogleReputationService.locations(session.clinicId) });
  } catch (error) {
    return fail(error, "No se pudieron leer las fichas de Google.");
  }
}

/** Elige la ficha de la sede y sincroniza. */
export async function POST(req: Request) {
  try {
    const session = await admin();
    const parsed = z.object({ accountName: z.string().max(60), locationName: z.string().max(60) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Elige una ficha." }, { status: 400 });
    return NextResponse.json({ ok: true, summary: await GoogleReputationService.selectLocation(session.clinicId, session.userId, parsed.data) });
  } catch (error) {
    return fail(error, "No se pudo elegir la ficha.");
  }
}
