import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";

export const dynamic = "force-dynamic";

const itemSchema = z.object({ title: z.string().trim().min(1).max(40), text: z.string().trim().min(1).max(1000) });
const listSchema = z.array(itemSchema).max(40);

/** GET -> respuestas rápidas guardadas de la sede (D-183). */
export async function GET(req: Request) {
  try {
    const session = await requireMetaChat(req, { mutating: false });
    const s = await prisma.clinicSettings.findUnique({ where: { clinicId: session.clinicId }, select: { crmQuickReplies: true } });
    const parsed = listSchema.safeParse(s?.crmQuickReplies);
    return NextResponse.json({ ok: true, items: parsed.success ? parsed.data : [] });
  } catch (error) {
    return errorResponse(error, "No se pudieron cargar las respuestas rápidas.", { exposeMessage: true });
  }
}

/** PUT { items } -> reemplaza las respuestas rápidas de la sede. */
export async function PUT(req: Request) {
  try {
    const session = await requireMetaChat(req, { mutating: true });
    const body = (await req.json().catch(() => ({}))) as { items?: unknown };
    const parsed = listSchema.safeParse(body.items);
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Revisa las respuestas: título y texto son obligatorios." }, { status: 400 });
    await prisma.clinicSettings.upsert({
      where: { clinicId: session.clinicId },
      create: { clinicId: session.clinicId, crmQuickReplies: parsed.data },
      update: { crmQuickReplies: parsed.data },
    });
    return NextResponse.json({ ok: true, items: parsed.data });
  } catch (error) {
    return errorResponse(error, "No se pudieron guardar las respuestas rápidas.", { exposeMessage: true });
  }
}
