import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { MassSendService } from "@/server/mass/MassSendService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** GET: estado de los envíos masivos de la sede (activos, cómo salen los correos, cuántos pacientes aceptan). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, ...(await MassSendService.status(session)) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo cargar la configuración.");
  }
}

const patchSchema = z.object({ enabled: z.boolean() });

/** PATCH: solo administración los activa o apaga. */
export async function PATCH(req: Request) {
  try {
    const session = await requireClinicSession();
    const { enabled } = patchSchema.parse(await req.json());
    return NextResponse.json({ ok: true, ...(await MassSendService.setEnabled(session, enabled)) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo guardar la configuración.");
  }
}
