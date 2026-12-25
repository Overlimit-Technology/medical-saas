import { NextResponse } from "next/server";
import { assertCronAuth } from "@/server/cron/cronAuth";
import { runDueJobs } from "@/server/cron/frequentJobs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/cron/al-dia: todo lo que depende de la hora, en un solo pedido. Lo llama Vercel cada 15 minutos. */
export async function GET(req: Request) {
  const denied = assertCronAuth(req);
  if (denied) return denied;
  const ran = await runDueJobs();
  const failed = ran.some((r) => r.status === "FAILED");
  return NextResponse.json({ ok: !failed, ran }, { status: failed ? 500 : 200 });
}
