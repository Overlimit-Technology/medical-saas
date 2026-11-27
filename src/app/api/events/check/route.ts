import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { EventsService } from "@/server/events/EventsService";
import { eventErrorResponse, eventInputSchema } from "@/server/events/http";

export const dynamic = "force-dynamic";

const bodySchema = eventInputSchema.extend({ excludeEventId: z.string().max(60).optional() });

/** POST /api/events/check -> choques del borrador con citas y otros eventos (para avisar antes de crear). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const { excludeEventId, ...input } = bodySchema.parse(await req.json());
    const result = await EventsService.conflicts(session, input, excludeEventId);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo revisar la agenda.");
  }
}
