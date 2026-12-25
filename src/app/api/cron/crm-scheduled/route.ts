import { NextResponse } from "next/server";
import { isCrmDemoMode } from "@/server/chat-meta/crmMode";
import { processScheduled } from "@/server/crm/scheduledMessages";
import { assertCronAuth } from "@/server/cron/cronAuth";
import { runJob } from "@/server/cron/JobRunner";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = assertCronAuth(req);
  if (denied) return denied;
  if (!process.env.CLINICAL_DATA_KEY) return NextResponse.json({ ok: false }, { status: 503 });
  if (isCrmDemoMode()) return NextResponse.json({ ok: false }, { status: 409 });

  const run = await runJob("crm-scheduled", processScheduled, { lockMs: 5 * 60_000 });
  if (run.status === "FAILED") return NextResponse.json({ ok: false, runId: run.runId }, { status: 500 });
  if (run.status === "SKIPPED") return NextResponse.json({ ok: true, skipped: true, runId: run.runId });
  return NextResponse.json({ ok: true, sent: run.result.processed, failed: run.result.failed ?? 0, runId: run.runId });
}
