import { NextResponse } from "next/server";
import { assertCronAuth } from "@/server/cron/cronAuth";
import { runJob } from "@/server/cron/JobRunner";
import { WaitlistService } from "@/server/waitlist/WaitlistService";

export const dynamic = "force-dynamic";

/** PA16 · GET /api/cron/waitlist: vence ofertas sin respuesta y ofrece el cupo al grupo siguiente (cada 5 min). */
export async function GET(req: Request) {
  const denied = assertCronAuth(req);
  if (denied) return denied;
  const run = await runJob("waitlist", async () => {
    const r = await WaitlistService.sweep();
    return { processed: r.offered, failed: 0, detail: r };
  });
  return NextResponse.json({ ok: run.status !== "FAILED", ...run }, { status: run.status === "FAILED" ? 500 : 200 });
}
