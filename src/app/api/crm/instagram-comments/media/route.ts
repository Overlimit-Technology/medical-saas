import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { prisma } from "@/lib/prisma";
import { readConnectionToken } from "@/server/chat-meta/metaConnections";
import { MetaGraphError } from "@/server/chat-meta/metaGraph";
import { listInstagramMedia } from "@/server/chat-meta/instagramComments";

/** GET /api/crm/instagram-comments/media -> últimas publicaciones de la cuenta de Instagram de la sede. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "CHAT");
    const connection = await prisma.metaConnection.findFirst({
      where: { clinicId: session.clinicId, channel: "INSTAGRAM", status: "CONNECTED" },
      select: { instagramAccountId: true, accessTokenEnc: true },
    });
    if (!connection?.instagramAccountId) {
      return NextResponse.json({ ok: false, error: "Conecta Instagram en Configuración > CRM para elegir publicaciones." }, { status: 409 });
    }
    const token = readConnectionToken(connection);
    if (!token.ok) return NextResponse.json({ ok: false, error: token.reason }, { status: 409 });
    const media = await listInstagramMedia({ token: token.token, accountId: connection.instagramAccountId });
    return NextResponse.json({ ok: true, media });
  } catch (error) {
    if (error instanceof MetaGraphError) return NextResponse.json({ ok: false, error: error.message }, { status: 502 });
    return apiError(error, "No se pudieron cargar las publicaciones.");
  }
}
