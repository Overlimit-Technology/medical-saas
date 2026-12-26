import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { EventsService } from "@/server/events/EventsService";
import { eventErrorResponse, originOf } from "@/server/events/http";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ status: z.enum(["REGISTERED", "CANCELLED", "ATTENDED", "NO_SHOW"]) });

/** PATCH /api/events/:id/registrations/:registrationId -> asistió, no vino, cancelar o pasar de la lista de espera. */
export async function PATCH(
  req: Request,
  props: { params: Promise<{ id: string; registrationId: string }> }
) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const { status } = bodySchema.parse(await req.json());
    const result = await EventsService.setRegistrationStatus(session, params.id, params.registrationId, status, originOf(req));
    return NextResponse.json(result);
  } catch (error) {
    return eventErrorResponse(error, "No se pudo actualizar la inscripción.");
  }
}
