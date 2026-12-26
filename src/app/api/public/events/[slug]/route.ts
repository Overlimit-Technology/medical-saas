import { NextResponse } from "next/server";
import { EventsService } from "@/server/events/EventsService";
import { eventErrorResponse } from "@/server/events/http";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";

export const dynamic = "force-dynamic";

/** GET /api/public/events/:slug -> datos públicos del evento y cupos de sus próximas fechas. */
export async function GET(req: Request, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  try {
    if (await isPublicRateLimited(req, "read")) {
      return NextResponse.json({ ok: false, error: "Demasiadas consultas. Espera un momento." }, { status: 429 });
    }
    const data = await EventsService.getPublic(params.slug);
    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo cargar el evento.");
  }
}
