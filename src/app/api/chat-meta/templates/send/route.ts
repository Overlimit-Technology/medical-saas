import { NextResponse } from "next/server";
import { MetaChatService } from "@/server/chat-meta/MetaChatService";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";
import { sendTemplateSchema } from "@/server/chat-meta/metaTemplates";

export const dynamic = "force-dynamic";

// Envia una plantilla aprobada a la conversacion (ADMIN o permiso CHAT_META).
export async function POST(req: Request) {
  try {
    const session = await requireMetaChat(req, { mutating: true });
    const parsed = sendTemplateSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ ok: false, code: "VALIDATION", error: "Datos invalidos." }, { status: 400 });
    }
    const item = await MetaChatService.sendTemplate({
      clinicId: session.clinicId,
      userId: session.userId,
      ...parsed.data,
    });
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return errorResponse(error, "No se pudo enviar la plantilla.", { exposeMessage: true });
  }
}
