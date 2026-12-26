import { NextResponse } from "next/server";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { CaptureService } from "@/server/crm/CaptureService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** POST /api/public/forms/[slug] -> envío público de un formulario de captación. */
export async function POST(req: Request, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  if (await isPublicRateLimited(req, "book")) {
    return NextResponse.json({ ok: false, error: "Recibimos varios envíos seguidos. Espera unos minutos e inténtalo de nuevo." }, { status: 429 });
  }
  try {
    const body = (await req.json().catch(() => ({}))) as { values?: Record<string, unknown>; privacy?: unknown; consent?: unknown; source?: unknown; website?: unknown; visitorId?: unknown };
    // Campo trampa: las personas no lo ven; si viene lleno, es un robot y se responde como si nada.
    if (typeof body.website === "string" && body.website.trim()) return NextResponse.json({ ok: true });
    await CaptureService.submit(params.slug, body);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo enviar el formulario.");
  }
}
