import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { MetaChatService } from "@/server/chat-meta/MetaChatService";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "CHAT_META");

    const data = await MetaChatService.listConversations(session.clinicId, session.userId);
    return NextResponse.json({ ok: true, items: data.items, summary: data.summary });
  } catch (error) {
    return apiError(error, "No se pudieron cargar las conversaciones Meta.");
  }
}
