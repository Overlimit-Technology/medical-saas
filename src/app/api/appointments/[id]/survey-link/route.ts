import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { apiError } from "@/server/http/apiError";
import { publicBaseUrl } from "@/server/chat-meta/dataDeletion";
import { SurveyError, SurveyService } from "@/server/surveys/SurveyService";

export const dynamic = "force-dynamic";

/** POST /api/appointments/:id/survey-link -> enlace personal de la encuesta para mandarlo por WhatsApp. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "AGENDA", "edit");
    requireRole(session, ["ADMIN"], "AGENDA");
    if (!(await SurveyService.isEnabled(session.clinicId))) {
      return NextResponse.json({ ok: false, error: "La encuesta de satisfacción está apagada en esta sede (CRM > Reputación)." }, { status: 409 });
    }
    const { token, expiresAt } = await SurveyService.createLink({ clinicId: session.clinicId, appointmentId: params.id, userId: session.userId });
    return NextResponse.json({ ok: true, url: `${publicBaseUrl(req)}${SurveyService.surveyPath(token)}`, expiresAt: expiresAt.toISOString() });
  } catch (error) {
    if (error instanceof SurveyError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.code === "not_found" ? 404 : 409 });
    }
    return apiError(error, "No se pudo crear el enlace de la encuesta.");
  }
}
