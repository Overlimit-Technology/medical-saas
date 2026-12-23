import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { MassSendService } from "@/server/mass/MassSendService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** GET /api/mass-sends/audience?eventId|promotionId&doctorId&months&q&canal=whatsapp -> pacientes a los que se puede enviar. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const params = new URL(req.url).searchParams;
    const months = Number(params.get("months"));
    const data = await MassSendService.audience(session, {
      eventId: params.get("eventId"),
      promotionId: params.get("promotionId"),
      doctorId: params.get("doctorId"),
      months: Number.isFinite(months) && months > 0 && months <= 60 ? months : null,
      channel: params.get("canal") === "whatsapp" ? "whatsapp" : "email",
      q: params.get("q")?.slice(0, 80) ?? null,
    });
    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo cargar la lista de pacientes.");
  }
}
