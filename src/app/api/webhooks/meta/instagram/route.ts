import type { NextRequest } from "next/server";
import { handleMetaWebhookEvent, handleMetaWebhookVerification } from "@/server/chat-meta/webhookHandler";

export const dynamic = "force-dynamic";

// URL antigua de produccion (ver ../whatsapp/route.ts). Los eventos de Instagram se enrutan por el ID
// de la cuenta; mientras no haya cuentas de Instagram conectadas se responden 200 sin guardar nada.
export async function GET(req: NextRequest) {
  return handleMetaWebhookVerification(req.nextUrl);
}

export async function POST(req: Request) {
  return handleMetaWebhookEvent(req);
}
