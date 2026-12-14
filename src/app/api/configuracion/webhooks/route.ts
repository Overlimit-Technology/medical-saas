import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireFeature } from "@/server/plans/EntitlementsService";
import { WebhookError, WebhookService } from "@/server/webhooks/WebhookService";

export const dynamic = "force-dynamic";

const schema = z.object({ url: z.string().trim().min(8).max(500), events: z.array(z.string()).min(1).max(10), description: z.string().trim().max(80).nullish() });

/** GET · F-062: webhooks de la sede y sus últimos envíos. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    return NextResponse.json({ ok: true, ...(await WebhookService.list(session.clinicId)) });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los webhooks.");
  }
}

/** POST {url, events, description?} · agrega un destino y devuelve su secreto una sola vez. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    await requireFeature(session.clinicId, "api_webhooks");
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Revisa la dirección y elige al menos un evento." }, { status: 400 });
    const created = await WebhookService.create(session.clinicId, parsed.data, session.userId, req);
    return NextResponse.json({ ok: true, ...created }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof WebhookError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return apiError(error, "No se pudo agregar el webhook.");
  }
}
