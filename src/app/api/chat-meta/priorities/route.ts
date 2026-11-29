import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { MetaChatService } from "@/server/chat-meta/MetaChatService";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const session = await requireMetaChat(req, { mutating: false });
    const settings = await prisma.clinicSettings.findUnique({
      where: { clinicId: session.clinicId }, select: { crmReplyTargetMinutes: true },
    });
    const counts = await MetaChatService.priorityCounts(session.clinicId, session.userId, settings?.crmReplyTargetMinutes ?? 60);
    return NextResponse.json({ ok: true, ...counts });
  } catch (error) {
    return errorResponse(error, "No se pudo consultar la espera de la bandeja.");
  }
}
