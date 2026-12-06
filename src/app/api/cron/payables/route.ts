import { NextResponse } from "next/server";
import { assertCronAuth } from "@/server/cron/cronAuth";
import { runJob } from "@/server/cron/JobRunner";
import { sweepDueAlerts } from "@/server/expenses/ExpensesService";

export const dynamic = "force-dynamic";

/** GC02 · GET /api/cron/payables: avisa las cuentas por pagar que vencen pronto o vencieron (una vez al día basta). */
export async function GET(req: Request) {
  const denied = assertCronAuth(req);
  if (denied) return denied;
  const run = await runJob("payables-due", async () => {
    const r = await sweepDueAlerts(new Date());
    return { processed: r.alerted, failed: 0, detail: r };
  });
  return NextResponse.json({ ok: run.status !== "FAILED", ...run }, { status: run.status === "FAILED" ? 500 : 200 });
}
