import { NextResponse } from "next/server";
import { z } from "zod";
import { isCrmDemoMode } from "@/server/chat-meta/crmMode";
import { MetaChatService } from "@/server/chat-meta/MetaChatService";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ text: z.string().trim().min(1).max(1000) });

// Solo modo prototipo: simula que el contacto escribe (no leidos, ventana de 24 h, reapertura).
export async function POST(req: Request, props: Params) {
  const params = await props.params;
  try {
    if (!isCrmDemoMode()) return NextResponse.json({ ok: false, error: "Solo disponible en modo prototipo." }, { status: 404 });
    const session = await requireMetaChat(req, { mutating: true });
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Escribe el mensaje del contacto." }, { status: 400 });
    const result = await MetaChatService.simulateInbound(session.clinicId, session.userId, params.id, parsed.data.text);
    return NextResponse.json({ ok: true, item: result.item }, { status: 201 });
  } catch (error) {
    return errorResponse(error, "No se pudo simular el mensaje.", { exposeMessage: true });
  }
}
