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

/** XC07 · Respaldo público: busca la sede por nombre en Google (Places API). Solo ADMIN. */
export async function GET(req: Request) {
  try {
    await admin();
    const q = new URL(req.url).searchParams.get("q") ?? "";
    return NextResponse.json({ ok: true, items: await GoogleReputationService.searchPlaces(q) });
  } catch (error) {
    return fail(error, "No se pudo buscar en Google.");
  }
}

/** Elige el lugar público de la sede y sincroniza. */
export async function POST(req: Request) {
  try {
    const session = await admin();
    const parsed = z.object({ placeId: z.string().max(300), name: z.string().max(200) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Elige un lugar." }, { status: 400 });
    return NextResponse.json({ ok: true, summary: await GoogleReputationService.selectPlace(session.clinicId, session.userId, parsed.data) });
  } catch (error) {
    return fail(error, "No se pudo elegir el lugar.");
  }
}

/** Quita el lugar público. */
export async function DELETE() {
  try {
    const session = await admin();
    await GoogleReputationService.clearPlace(session.clinicId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return fail(error, "No se pudo quitar el lugar.");
  }
}
