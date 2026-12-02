import { NextResponse } from "next/server";
import { FlowEngine } from "@/server/crm/flows/FlowEngine";
import { EmailCampaignsService } from "@/server/crm/EmailCampaignsService";
import { runDailyDigest } from "@/server/crm/DailyDigest";

export const dynamic = "force-dynamic";

/**
 * Cron del CRM: automatizaciones (D-172: esperas vencidas e interesados detenidos) y campañas de correo
 * (D-178: inicia las programadas y envía el siguiente lote).
 * Configurar un cron externo cada 5 minutos con `Authorization: Bearer <CRON_SECRET>`.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const flows = await FlowEngine.runDue();
  const email = await EmailCampaignsService.processDue();
  const digest = await runDailyDigest().catch(() => null);
  return NextResponse.json({ ok: true, flows, email, digest });
}
