import { NextResponse } from "next/server";
import { assertCronAuth } from "@/server/cron/cronAuth";
import { runJob } from "@/server/cron/JobRunner";
import { generateCharges, runDunning } from "@/server/billing/SubscriptionBillingService";

export const dynamic = "force-dynamic";

/** 3.5 · GET /api/cron/billing (una vez al día, 12:00 de Chile): genera los cobros del día, cobra la tarjeta y lleva la morosidad. */
export async function GET(req: Request) {
  const denied = assertCronAuth(req);
  if (denied) return denied;
  const run = await runJob("billing", async () => {
    const generated = await generateCharges();
    const dunning = await runDunning();
    return { processed: generated.created + dunning.reminded + dunning.locked, failed: 0, detail: { generated, dunning } };
  });
  return NextResponse.json({ ok: run.status !== "FAILED", ...run }, { status: run.status === "FAILED" ? 500 : 200 });
}
