import { NextResponse } from "next/server";
import { ConsentRequestService } from "@/server/consents/ConsentRequestService";
import { consentFail, consentStaffSession } from "@/server/consents/consentHttp";

export const dynamic = "force-dynamic";

/** PA04 · Consentimientos que pide la cita y su estado (firmado, pendiente o falta). */
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await consentStaffSession();
    const attentionTypeKey = new URL(req.url).searchParams.get("attentionTypeKey");
    const result = await ConsentRequestService.forAppointment(session.clinicId, params.id, attentionTypeKey);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return consentFail(error, "No se pudieron cargar los consentimientos de la cita.");
  }
}
