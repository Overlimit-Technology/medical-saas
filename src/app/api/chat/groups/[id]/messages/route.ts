import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession } from "@/server/auth/requireSession";
import { isRateLimitedShared } from "@/server/rateLimit/sharedRateLimit";
import { GroupChatError, GroupChatService } from "@/server/chat/GroupChatService";

export const dynamic = "force-dynamic";

const schema = z.object({
  text: z.string().max(4000).default(""),
  attachment: z.object({ url: z.string().url(), fileName: z.string().min(1).max(200), fileType: z.string().min(1).max(100), fileSize: z.number().int().positive().max(10 * 1024 * 1024) }).optional(),
});

/** GET · mensajes del grupo (últimos 200) y lo marca como leído. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const items = await GroupChatService.messages({ clinicId: session.clinicId, userId: session.userId, role: session.role }, params.id);
    return NextResponse.json({ ok: true, currentUserId: session.userId, items });
  } catch (error) {
    if (error instanceof GroupChatError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return apiError(error, "No se pudieron cargar los mensajes.");
  }
}

/** POST {text, attachment?} · envía un mensaje al grupo. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    if (await isRateLimitedShared(`group-chat:${session.userId}`, 60_000, 60)) return NextResponse.json({ ok: false, error: "Vas muy rápido. Espera un momento." }, { status: 429 });
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const item = await GroupChatService.send({ clinicId: session.clinicId, userId: session.userId, role: session.role }, params.id, parsed.data);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    if (error instanceof GroupChatError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return apiError(error, "No se pudo enviar el mensaje.");
  }
}
