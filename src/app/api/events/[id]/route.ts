import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { EventsService } from "@/server/events/EventsService";
import { eventErrorResponse, eventInputSchema } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** GET /api/events/:id -> evento con sus fechas e inscritos. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const data = await EventsService.get(session, params.id);
    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo cargar el evento.");
  }
}

const patchSchema = z.union([z.object({ action: z.literal("cancel") }), eventInputSchema.extend({ action: z.literal("update") })]);

/** PATCH /api/events/:id -> { action: "update", ...campos } o { action: "cancel" }. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const body = patchSchema.parse(await req.json());
    const item = body.action === "cancel" ? await EventsService.cancel(session, params.id) : await EventsService.update(session, params.id, body);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo guardar el evento.");
  }
}
