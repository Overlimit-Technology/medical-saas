import { NextResponse } from "next/server";
import { FlowEngine } from "@/server/crm/flows/FlowEngine";
import { EmailCampaignsService } from "@/server/crm/EmailCampaignsService";
import { runDailyDigest } from "@/server/crm/DailyDigest";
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
  const run = await runJob("crm-flows", async () => {
    const flows = await FlowEngine.runDue();
    const email = await EmailCampaignsService.processDue();
    const digest = await runDailyDigest().catch(() => null);
    return { processed: 0, detail: { flows: numbersOnly(flows), email: numbersOnly(email), digest: numbersOnly(digest) } };
  });
  if (run.status === "FAILED") return NextResponse.json({ ok: false, runId: run.runId }, { status: 500 });
  if (run.status === "SKIPPED") return NextResponse.json({ ok: true, skipped: true, runId: run.runId });
  return NextResponse.json({ ok: true, runId: run.runId, ...run.result.detail });
}

/** Deja solo cantidades (sin nombres ni correos) para el registro de ejecuciones. */
function numbersOnly(value: unknown): Record<string, number | boolean> | null {
  if (!value || typeof value !== "object") return null;
  const out: Record<string, number | boolean> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === "number" || typeof v === "boolean") out[k] = v;
  }
  return out;
}
