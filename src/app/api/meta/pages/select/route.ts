import { NextResponse } from "next/server";
import { z } from "zod";
import { toPublicConnection } from "@/server/chat-meta/metaConnections";
import { demoModeBlocked, errorResponse, requireMetaAdmin } from "@/server/chat-meta/metaApi";
import { selectPage } from "@/server/chat-meta/metaPages";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  connectionId: z.string().min(1).max(64),
  pageId: z.string().regex(/^\d{1,32}$/),
});

// Segundo paso de Messenger/Instagram cuando el usuario administra varias paginas.
export async function POST(req: Request) {
  try {
    const session = await requireMetaAdmin(req, { mutating: true });
    const blocked = demoModeBlocked();
    if (blocked) return blocked;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Elige una página válida." }, { status: 400 });
    const connection = await selectPage({ clinicId: session.clinicId, userId: session.userId, ...parsed.data });
    return NextResponse.json({ ok: true, connection: toPublicConnection(connection) });
  } catch (error) {
    return errorResponse(error, "No se pudo conectar la página.");
  }
}
