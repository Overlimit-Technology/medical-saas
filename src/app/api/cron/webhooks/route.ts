import { NextResponse } from "next/server";
import { assertCronAuth } from "@/server/cron/cronAuth";
import { runJob } from "@/server/cron/JobRunner";
import { WebhookService } from "@/server/webhooks/WebhookService";

export const dynamic = "force-dynamic";

/** F-062 · Detecta cambios, envía los webhooks pendientes y reintenta. Cada 5 minutos. */
export async function GET(req: Request) {
  const denied = assertCronAuth(req);
  if (denied) return denied;
  const run = await runJob("webhooks", () => WebhookService.runCycle(new Date(), 40_000), { lockMs: 5 * 60_000 });
  if (run.status === "FAILED") return NextResponse.json({ ok: false, runId: run.runId }, { status: 500 });
  if (run.status === "SKIPPED") return NextResponse.json({ ok: true, skipped: true, runId: run.runId });
  return NextResponse.json({ ok: true, ...run.result, runId: run.runId });
}
