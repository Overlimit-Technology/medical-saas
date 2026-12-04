import { NextResponse } from "next/server";
import { assertCronAuth } from "@/server/cron/cronAuth";
import { runJob } from "@/server/cron/JobRunner";
import { MessagingService } from "@/server/messaging/MessagingService";

export const dynamic = "force-dynamic";

/** PS12 · Envía los mensajes que quedaron en cola por las horas de silencio de la sede. Cada 5 minutos. */
export async function GET(req: Request) {
  const denied = assertCronAuth(req);
  if (denied) return denied;
  const run = await runJob("messaging-queue", () => MessagingService.dispatchQueued(50), { lockMs: 5 * 60_000 });
  if (run.status === "FAILED") return NextResponse.json({ ok: false, runId: run.runId }, { status: 500 });
  if (run.status === "SKIPPED") return NextResponse.json({ ok: true, skipped: true, runId: run.runId });
  return NextResponse.json({ ok: true, ...run.result, runId: run.runId });
}
