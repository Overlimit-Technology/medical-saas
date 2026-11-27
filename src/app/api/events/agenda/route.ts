import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireClinicSession } from "@/server/auth/requireSession";
import { EventsService } from "@/server/events/EventsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

const MAX_RANGE_MS = 45 * 86_400_000;

/** GET /api/events/agenda?from&to -> fechas de eventos en el rango, para dibujarlas en la agenda. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const params = new URL(req.url).searchParams;
    const from = new Date(params.get("from") ?? "");
    const to = new Date(params.get("to") ?? "");
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from || to.getTime() - from.getTime() > MAX_RANGE_MS) {
      return NextResponse.json({ ok: false, error: "Rango no válido." }, { status: 400 });
    }
    const items = await EventsService.busyIntervals(prisma, session.clinicId, from, to);
    return NextResponse.json({
      ok: true,
      items: items.map((i) => ({ ...i, startAt: i.startAt.toISOString(), endAt: i.endAt.toISOString() })),
    });
  } catch (error) {
    return eventErrorResponse(error, "No se pudieron cargar los eventos de la agenda.");
  }
}
