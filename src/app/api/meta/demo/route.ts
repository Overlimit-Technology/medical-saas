import { NextResponse } from "next/server";
import { z } from "zod";
import { isCrmDemoMode } from "@/server/chat-meta/crmMode";
import { errorResponse, requireMetaAdmin } from "@/server/chat-meta/metaApi";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  channel: z.enum(["WHATSAPP", "INSTAGRAM", "MESSENGER"]),
  state: z.enum(["DISCONNECTED", "CONNECTING", "CONNECTED", "ERROR"]),
  step: z.coerce.number().int().min(1).max(3).optional(),
});

// Solo modo prototipo: cambia el estado simulado de un canal (conectar paso a paso, error, desconectar).
// Nunca toca la tabla MetaConnection ni llama a Meta.
export async function POST(req: Request) {
  try {
    if (!isCrmDemoMode()) return NextResponse.json({ ok: false, error: "Solo disponible en modo prototipo." }, { status: 404 });
    const session = await requireMetaAdmin(req, { mutating: true });
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const { setDemoConnection } = await import("@/server/chat-meta/demo/demoData");
    await setDemoConnection(session.clinicId, parsed.data.channel, parsed.data.state, parsed.data.step ?? 1);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, "No se pudo cambiar el estado de ejemplo.");
  }
}
