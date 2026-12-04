import { NextResponse } from "next/server";
import { publicBaseUrl } from "@/server/chat-meta/dataDeletion";
import { SurveyService } from "@/server/surveys/SurveyService";
import { assertCronAuth } from "@/server/cron/cronAuth";
import { runJob } from "@/server/cron/JobRunner";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/satisfaction-surveys
 * Manda por correo la encuesta de las atenciones de hoy (y de ayer, si quedó alguna).
 * Lo llama el cron de Vercel una vez al día (vercel.json), con `Authorization: Bearer CRON_SECRET`.
 * También acepta `x-cron-secret`, como el cron de recordatorios.
 */
export async function GET(req: Request) {
  const denied = assertCronAuth(req);
  if (denied) return denied;

  const origin = publicBaseUrl(req);
  const run = await runJob("satisfaction-surveys", async () => {
    const result = await SurveyService.sendDue({ origin });
    // Solo cantidades en el registro: los errores pueden traer correos.
    return {
      processed: result.sent,
      failed: result.errors.length,
      detail: { total: result.total, skipped: result.skipped },
    };
  });
  return NextResponse.json(
    { ok: run.status !== "FAILED", ranAt: new Date().toISOString(), ...run },
    { status: run.status === "FAILED" ? 500 : 200 },
  );
}
