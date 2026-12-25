import { runDailyDigest } from "@/server/crm/DailyDigest";
import { EmailCampaignsService } from "@/server/crm/EmailCampaignsService";
import { FlowEngine } from "@/server/crm/flows/FlowEngine";

/** Esperas vencidas de las automatizaciones, el siguiente lote de las campañas de correo y el resumen del día. */
export async function processCrmFlows() {
  const flows = await FlowEngine.runDue();
  const email = await EmailCampaignsService.processDue();
  const digest = await runDailyDigest().catch(() => null);
  return { processed: 0, detail: { flows: numbersOnly(flows), email: numbersOnly(email), digest: numbersOnly(digest) } };
}

/** Deja solo cantidades (sin nombres ni correos) para el registro de ejecuciones. */
function numbersOnly(value: unknown): Record<string, number | boolean> | null {
  if (!value || typeof value !== "object") return null;
  const out: Record<string, number | boolean> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === "number" || typeof v === "boolean") out[k] = v;
  }
  return out;
}
