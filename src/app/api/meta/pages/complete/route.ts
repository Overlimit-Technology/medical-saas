import { NextResponse } from "next/server";
import { z } from "zod";
import { toPublicConnection } from "@/server/chat-meta/metaConnections";
import { demoModeBlocked, errorResponse, requireMetaAdmin } from "@/server/chat-meta/metaApi";
import { completePageConnection } from "@/server/chat-meta/metaPages";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  channel: z.enum(["MESSENGER", "INSTAGRAM"]),
  code: z.string().min(8).max(2048).regex(/^[^\s]+$/),
});

// Conecta Messenger o Instagram con el code de Facebook Login for Business. Si el usuario administra
// varias paginas, responde needsSelection con la lista para elegir (POST /api/meta/pages/select).
export async function POST(req: Request) {
  try {
    const session = await requireMetaAdmin(req, { mutating: true });
    const blocked = demoModeBlocked();
    if (blocked) return blocked;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos del flujo de Meta." }, { status: 400 });
    const result = await completePageConnection({ clinicId: session.clinicId, userId: session.userId, ...parsed.data });
    return NextResponse.json({
      ok: true,
      needsSelection: result.needsSelection,
      pages: result.pages,
      connection: toPublicConnection(result.connection),
    });
  } catch (error) {
    return errorResponse(error, "No se pudo completar la conexión con Meta.");
  }
}
