import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireFeature, getEntitlements } from "@/server/plans/EntitlementsService";
import { hasFeature } from "@/lib/plans/entitlements";
import { ApiAuthError, ApiKeyService } from "@/server/api/ApiKeyService";

export const dynamic = "force-dynamic";

const schema = z.object({ name: z.string().trim().min(1).max(60), scopes: z.array(z.string()).min(1).max(10) });

/** GET · F-062: llaves de la sede (sin la llave en sí). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const available = hasFeature(await getEntitlements(session.clinicId), "api_webhooks");
    return NextResponse.json({ ok: true, available, items: await ApiKeyService.list(session.clinicId) });
  } catch (error) {
    return apiError(error, "No se pudieron cargar las llaves.");
  }
}

/** POST {name, scopes} · crea una llave y la devuelve una sola vez. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    await requireFeature(session.clinicId, "api_webhooks");
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Escribe un nombre y elige al menos un permiso." }, { status: 400 });
    const created = await ApiKeyService.create(session.clinicId, parsed.data, session.userId, req);
    return NextResponse.json({ ok: true, ...created }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ApiAuthError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return apiError(error, "No se pudo crear la llave.");
  }
}
