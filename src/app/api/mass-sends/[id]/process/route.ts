import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { MassSendService } from "@/server/mass/MassSendService";
import { eventErrorResponse, originOf } from "@/server/events/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Un lote son unos pocos correos; con 60 s sobra aunque Gmail responda lento.
export const maxDuration = 60;

/** POST /api/mass-sends/:id/process -> envía el siguiente lote y devuelve el avance. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const progress = await MassSendService.processBatch(session, params.id, originOf(req));
    return NextResponse.json({ ok: true, ...progress });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo continuar el envío.");
  }
}
