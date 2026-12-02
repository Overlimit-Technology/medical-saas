import { NextResponse } from "next/server";
import { publicBaseUrl } from "@/server/chat-meta/dataDeletion";
import { SurveyService } from "@/server/surveys/SurveyService";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/satisfaction-surveys
 * Manda por correo la encuesta de las atenciones de hoy (y de ayer, si quedó alguna).
 * Lo llama el cron de Vercel una vez al día (vercel.json), con `Authorization: Bearer CRON_SECRET`.
 * También acepta `x-cron-secret`, como el cron de recordatorios.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  const legacy = req.headers.get("x-cron-secret");
  if (!secret || (auth !== `Bearer ${secret}` && legacy !== secret)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const result = await SurveyService.sendDue({ origin: publicBaseUrl(req) });
  return NextResponse.json({ ok: true, ranAt: new Date().toISOString(), ...result });
}
