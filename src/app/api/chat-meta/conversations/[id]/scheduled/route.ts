import { NextResponse } from "next/server";
import { z } from "zod";
import { encryptField } from "@/server/security/fieldCrypto";
import { ensureClinicalKeyReady } from "@/server/security/clinicalCanary";
import { prisma } from "@/lib/prisma";
import { MetaChatService } from "@/server/chat-meta/MetaChatService";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";
import { isCrmDemoMode } from "@/server/chat-meta/crmMode";

type Params = { params: Promise<{ id: string }> };

const schema = z.object({
  sendAt: z.string().datetime(),
  text: z.string().trim().min(1).max(4096),
});

export async function GET(req: Request, props: Params) {
  const params = await props.params;
  try {
    const { clinicId } = await requireMetaChat(req, { mutating: false });
    const items = await prisma.crmScheduledMessage.findMany({
      where: { clinicId, conversationId: params.id },
      select: { id: true, sendAt: true, status: true },
      orderBy: { sendAt: "desc" },
      take: 30,
    });
    return NextResponse.json({ ok: true, items });
  } catch (error) {
    return errorResponse(error, "No se pudieron cargar los envíos programados.");
  }
}

export async function POST(req: Request, props: Params) {
  const params = await props.params;
  try {
    const { clinicId, userId } = await requireMetaChat(req, { mutating: true });
    if (!process.env.CRON_SECRET || !process.env.CLINICAL_DATA_KEY) return NextResponse.json({ ok: false, error: "La programación aún no está habilitada en este entorno." }, { status: 503 });
    if (isCrmDemoMode()) return NextResponse.json({ ok: false, error: "La programación requiere una bandeja conectada." }, { status: 409 });
    const input = schema.safeParse(await req.json().catch(() => null));
    if (!input.success) return NextResponse.json({ ok: false, error: "Revisa el mensaje y la fecha." }, { status: 400 });
    const sendAt = new Date(input.data.sendAt);
    const now = Date.now();
    if (sendAt.getTime() <= now || sendAt.getTime() > now + 30 * 86_400_000) {
      return NextResponse.json({ ok: false, error: "Elige una fecha dentro de los próximos 30 días." }, { status: 400 });
    }
    const { conversation } = await MetaChatService.getConversation(clinicId, userId, params.id);
    if (conversation.channel === "WHATSAPP" && (!conversation.windowExpiresAt || Date.parse(conversation.windowExpiresAt) <= sendAt.getTime())) {
      return NextResponse.json({ ok: false, error: "El envío debe ocurrir dentro de la ventana de WhatsApp." }, { status: 409 });
    }
    await ensureClinicalKeyReady();
    const item = await prisma.crmScheduledMessage.create({
      data: { clinicId, userId, conversationId: params.id, sendAt, text: encryptField(input.data.text) },
      select: { id: true, sendAt: true, status: true },
    });
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return errorResponse(error, "No se pudo programar el mensaje.");
  }
}

export async function DELETE(req: Request, props: Params) {
  const params = await props.params;
  try {
    const { clinicId } = await requireMetaChat(req, { mutating: true });
    const id = new URL(req.url).searchParams.get("id") ?? "";
    const result = await prisma.crmScheduledMessage.updateMany({
      where: { id, clinicId, conversationId: params.id, status: "PENDING" },
      data: { status: "CANCELLED", text: "" },
    });
    return NextResponse.json({ ok: result.count === 1 }, { status: result.count ? 200 : 409 });
  } catch (error) {
    return errorResponse(error, "No se pudo cancelar el envío.");
  }
}
