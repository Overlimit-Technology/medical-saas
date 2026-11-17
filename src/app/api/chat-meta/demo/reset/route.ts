import { NextResponse } from "next/server";
import { isCrmDemoMode } from "@/server/chat-meta/crmMode";
import { getInboxDirectory } from "@/server/chat-meta/inboxDirectory";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";

export const dynamic = "force-dynamic";

// Solo modo prototipo: borra y vuelve a sembrar los datos de ejemplo de la sede (nunca toca datos reales).
export async function POST(req: Request) {
  try {
    if (!isCrmDemoMode()) return NextResponse.json({ ok: false, error: "Solo disponible en modo prototipo." }, { status: 404 });
    const session = await requireMetaChat(req, { mutating: true });
    const directory = getInboxDirectory();
    const team = await directory.listTeam(session.clinicId);
    const ordered = [...team.filter((m) => m.id === session.userId), ...team.filter((m) => m.id !== session.userId)];
    if (ordered.length === 0) ordered.push({ id: session.userId, name: await directory.userLabel(session.userId), role: "", initials: "" });
    const { resetDemoData } = await import("@/server/chat-meta/demo/demoData");
    await resetDemoData(session.clinicId, ordered);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, "No se pudieron reiniciar los datos de ejemplo.", { exposeMessage: true });
  }
}
