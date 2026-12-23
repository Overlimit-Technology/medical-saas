import { NextResponse } from "next/server";
import { assertCronAuth } from "@/server/cron/cronAuth";
import { runJob } from "@/server/cron/JobRunner";
import { sweepSupplies } from "@/server/inventory/sweep";
import { sweepDueAlerts } from "@/server/expenses/ExpensesService";

export const dynamic = "force-dynamic";

/** GC02 · GET /api/cron/payables: una vez al día avisa las cuentas por pagar y los insumos que se acaban o hay que contar. */
export async function GET(req: Request) {
  const denied = assertCronAuth(req);
  if (denied) return denied;
  const run = await runJob("payables-due", async () => {
    const r = await sweepDueAlerts(new Date());
    return { processed: r.alerted, failed: 0, detail: r };
  });
  const supplies = await runJob("supplies-low", sweepSupplies);
  const failed = run.status === "FAILED" || supplies.status === "FAILED";
  return NextResponse.json({ ok: !failed, ...run, supplies }, { status: failed ? 500 : 200 });
}
