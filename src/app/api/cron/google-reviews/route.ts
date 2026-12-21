import { NextResponse } from "next/server";
import { assertCronAuth } from "@/server/cron/cronAuth";
import { runJob } from "@/server/cron/JobRunner";
import { GoogleReputationService } from "@/server/crm/google/GoogleReputationService";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** XC07 · GET /api/cron/google-reviews: sincroniza una vez al día la nota y las reseñas de Google de cada clínica. */
export async function GET(req: Request) {
  const denied = assertCronAuth(req);
  if (denied) return denied;
  const run = await runJob("google-reviews", async () => {
    const r = await GoogleReputationService.syncAll();
    return { processed: r.ok, failed: r.failed, detail: r };
  });
  return NextResponse.json({ ok: run.status !== "FAILED", ...run }, { status: run.status === "FAILED" ? 500 : 200 });
}
