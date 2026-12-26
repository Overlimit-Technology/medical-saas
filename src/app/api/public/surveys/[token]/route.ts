import { NextResponse } from "next/server";
import { z } from "zod";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { SurveyError, SurveyService } from "@/server/surveys/SurveyService";
import { SURVEY_COMMENT_MAX } from "@/lib/surveys";
import { reportError } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  score: z.number().int().min(1).max(5),
  comment: z.string().max(SURVEY_COMMENT_MAX * 2).optional(),
  // Campo trampa para robots: una persona nunca lo llena.
  website: z.string().max(200).optional(),
});

const STATUS: Record<SurveyError["code"], number> = { not_found: 404, not_attended: 409, already_answered: 409, expired: 410, invalid: 400 };

/** POST /api/public/surveys/:token -> guarda la respuesta del paciente (una sola vez). */
export async function POST(req: Request, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  if (await isPublicRateLimited(req, "book")) {
    return NextResponse.json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }, { status: 429 });
  }
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Elige una nota de 1 a 5." }, { status: 400 });
  if (parsed.data.website) return NextResponse.json({ ok: true });
  try {
    await SurveyService.respond(params.token.slice(0, 100), parsed.data);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof SurveyError) return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status: STATUS[error.code] });
    console.error("[encuesta] no se pudo guardar", error);
    await reportError(error, { source: "api", route: "/api/public/surveys/[token]", status: 500 });
    return NextResponse.json({ ok: false, error: "No pudimos guardar tu respuesta. Inténtalo de nuevo." }, { status: 500 });
  }
}
