import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireClinicSession } from "@/server/auth/requireSession";
import { EventsService, canCreateEvents } from "@/server/events/EventsService";
import { eventErrorResponse, eventInputSchema } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** GET /api/events?scope=upcoming|past -> eventos de la sede, más salas y personas para el formulario. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const scope = new URL(req.url).searchParams.get("scope") === "past" ? "past" : "upcoming";
    const [list, options, clinic] = await Promise.all([
      EventsService.list(session, scope),
      EventsService.options(session.clinicId),
      prisma.clinic.findUnique({ where: { id: session.clinicId }, select: { name: true, address: true } }),
    ]);
    return NextResponse.json({
      ok: true,
      ...list,
      options,
      clinic: { name: clinic?.name ?? "", address: clinic?.address ?? null },
      me: { id: session.userId, role: session.role },
      can: { create: canCreateEvents(session) },
    });
  } catch (error) {
    return eventErrorResponse(error, "No se pudieron cargar los eventos.");
  }
}

/** POST /api/events -> crea el evento. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const input = eventInputSchema.parse(await req.json());
    const item = await EventsService.create(session, input);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo crear el evento.");
  }
}
