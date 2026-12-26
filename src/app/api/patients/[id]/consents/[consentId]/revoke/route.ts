import { NextResponse } from "next/server";
import { z } from "zod";
import { ConsentRequestService } from "@/server/consents/ConsentRequestService";
import { consentFail, consentStaffSession } from "@/server/consents/consentHttp";
import { requireAction } from "@/server/auth/requireAction";
import { canSeeClinical } from "@/lib/navigation";

export const dynamic = "force-dynamic";

const schema = z.object({ reason: z.string().trim().min(5, "Escribe el motivo de la revocación.").max(500) });

/** PA04 · Revoca un consentimiento; el motivo es obligatorio y queda en el Historial. */
export async function POST(
  req: Request,
  props: { params: Promise<{ id: string; consentId: string }> }
) {
  const params = await props.params;
  try {
    const session = await consentStaffSession();
    if (!canSeeClinical(session)) requireAction(session, "PATIENTS", "edit");
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: body.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    await ConsentRequestService.revoke({ clinicId: session.clinicId, patientId: params.id, consentId: params.consentId, reason: body.data.reason, actor: { userId: session.userId, role: session.role } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return consentFail(error, "No se pudo revocar el consentimiento.");
  }
}
