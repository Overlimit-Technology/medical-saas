import { refreshReplyAlerts } from "@/server/chat-meta/replyAlerts";
import { NextResponse } from "next/server";
import { crmModeInfo } from "@/server/chat-meta/crmMode";
import { getInboxDirectory } from "@/server/chat-meta/inboxDirectory";
import { MetaChatService } from "@/server/chat-meta/MetaChatService";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";

export const dynamic = "force-dynamic";

// Lista de conversaciones de la sede (ADMIN o permiso CHAT_META), con contadores de las pestanas
// Mias / Sin asignar / Todas, el equipo asignable y el modo (real o prototipo).
export async function GET(req: Request) {
  try {
    const session = await requireMetaChat(req, { mutating: false });
    const data = await MetaChatService.listConversations(session.clinicId, session.userId);
    if (data.store === "real") {
      await refreshReplyAlerts(session, data.items).catch(() => console.error("[crm] No se pudo actualizar la campana."));
    }
    const team = await getInboxDirectory().listTeam(session.clinicId);
    return NextResponse.json({
      ok: true,
      items: data.items,
      summary: data.summary,
      tabs: data.tabs,
      team,
      currentUserId: session.userId,
      isAdmin: session.role === "ADMIN" || session.isSuperAdmin,
      mode: crmModeInfo(),
    });
  } catch (error) {
    return errorResponse(error, "No se pudieron cargar las conversaciones.", { exposeMessage: true });
  }
}
