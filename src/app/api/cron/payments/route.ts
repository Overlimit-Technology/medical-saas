import { NextResponse } from "next/server";
import { assertCronAuth } from "@/server/cron/cronAuth";
import { runJob } from "@/server/cron/JobRunner";
import { sweepExpiredDeposits } from "@/server/payments/DepositService";

export const dynamic = "force-dynamic";

/** 3.2 · GET /api/cron/payments: vence abonos sin pagar y libera la hora (cada 5 min, igual que waitlist). */
export async function GET(req: Request) {
  const denied = assertCronAuth(req);
  if (denied) return denied;
  const run = await runJob("payments", async () => {
    const r = await sweepExpiredDeposits();
    return { processed: r.expired, failed: 0, detail: r };
  });
  return NextResponse.json({ ok: run.status !== "FAILED", ...run }, { status: run.status === "FAILED" ? 500 : 200 });
}
