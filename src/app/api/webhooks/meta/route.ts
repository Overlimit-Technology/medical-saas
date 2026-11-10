import type { NextRequest } from "next/server";
import { handleMetaWebhookEvent, handleMetaWebhookVerification } from "@/server/chat-meta/webhookHandler";

export const dynamic = "force-dynamic";

// Webhook unico de ZENSYA para todas las sedes (una sola app de Meta).
// Se configura una vez en el panel de Meta: https://<dominio>/api/webhooks/meta
export async function GET(req: NextRequest) {
  return handleMetaWebhookVerification(req.nextUrl);
}

export async function POST(req: Request) {
  return handleMetaWebhookEvent(req);
}
