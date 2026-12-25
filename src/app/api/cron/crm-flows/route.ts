import { NextResponse } from "next/server";
import { processCrmFlows } from "@/server/crm/dueFlows";
import { assertCronAuth } from "@/server/cron/cronAuth";
import { runJob } from "@/server/cron/JobRunner";

export const dynamic = "force-dynamic";

/**
 * Cron del CRM: automatizaciones (D-172: esperas vencidas e interesados detenidos) y campañas de correo
 * (D-178: inicia las programadas y envía el siguiente lote).
 * Configurar un cron externo cada 5 minutos con `Authorization: Bearer <CRON_SECRET>`.
 */
export async function GET(req: Request) {
  const denied = assertCronAuth(req);
  if (denied) return denied;
  const run = await runJob("crm-flows", processCrmFlows);
  if (run.status === "FAILED") return NextResponse.json({ ok: false, runId: run.runId }, { status: 500 });
  if (run.status === "SKIPPED") return NextResponse.json({ ok: true, skipped: true, runId: run.runId });
  return NextResponse.json({ ok: true, runId: run.runId, ...run.result.detail });
}
