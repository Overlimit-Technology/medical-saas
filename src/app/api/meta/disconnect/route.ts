import { NextResponse } from "next/server";
import { z } from "zod";
import { disconnectConnection } from "@/server/chat-meta/embeddedSignup";
import { toPublicConnection } from "@/server/chat-meta/metaConnections";
import { demoModeBlocked, errorResponse, requireMetaAdmin } from "@/server/chat-meta/metaApi";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ connectionId: z.string().min(1).max(64).optional().nullable() });

// Desuscribe la app del WABA y borra el token guardado.
export async function POST(req: Request) {
  try {
    const session = await requireMetaAdmin(req, { mutating: true });
    const blocked = demoModeBlocked();
    if (blocked) return blocked;
    const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Datos invalidos." }, { status: 400 });
    }
    const result = await disconnectConnection(session.clinicId, session.userId, parsed.data.connectionId);
    return NextResponse.json({ ok: true, warning: result.warning, connection: toPublicConnection(result.connection) });
  } catch (error) {
    return errorResponse(error, "No se pudo desconectar WhatsApp.");
  }
}
