import { NextResponse } from "next/server";
import { assertCronAuth } from "@/server/cron/cronAuth";
import { runJob } from "@/server/cron/JobRunner";
import { AppointmentAutomationService } from "@/server/automations/AppointmentAutomationService";

export const dynamic = "force-dynamic";

/** OP01 · GET /api/cron/appointment-automations: corre las automatizaciones de citas que dependen del tiempo (cada 5 min). */
export async function GET(req: Request) {
  const denied = assertCronAuth(req);
  if (denied) return denied;
  const run = await runJob("appointment-automations", async () => {
    const r = await AppointmentAutomationService.sweep();
    return { processed: r.done, failed: r.failed, detail: r };
  });
  return NextResponse.json({ ok: run.status !== "FAILED", ...run }, { status: run.status === "FAILED" ? 500 : 200 });
}
