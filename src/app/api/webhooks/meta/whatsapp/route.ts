import type { NextRequest } from "next/server";
import { handleMetaWebhookEvent, handleMetaWebhookVerification } from "@/server/chat-meta/webhookHandler";

export const dynamic = "force-dynamic";

// URL antigua de produccion. Sigue respondiendo (verificacion GET y POST) y reenvia al procesador
// nuevo: ahora exige firma y enruta por phone_number_id en lugar de usar META_DEFAULT_CLINIC_ID.
// Ver "Compatibilidad" en docs/CRM-META-TECH-PROVIDER.md.
export async function GET(req: NextRequest) {
  return handleMetaWebhookVerification(req.nextUrl);
}

export async function POST(req: Request) {
  return handleMetaWebhookEvent(req);
}
