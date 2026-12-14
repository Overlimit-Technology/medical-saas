import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession } from "@/server/auth/requireSession";
import { GroupChatError, GroupChatService } from "@/server/chat/GroupChatService";

export const dynamic = "force-dynamic";

const actorOf = (s: { clinicId: string; userId: string; role: string }) => ({ clinicId: s.clinicId, userId: s.userId, role: s.role });

/** GET · F-032: grupos del chat donde estoy, con el último mensaje y los no leídos. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, items: await GroupChatService.list(actorOf(session)) });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los grupos.");
  }
}

/** POST {name, memberIds} · crea un grupo (quien lo crea queda dentro). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const parsed = z.object({ name: z.string().max(120), memberIds: z.array(z.string().min(1)).max(100) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    return NextResponse.json({ ok: true, ...(await GroupChatService.create(actorOf(session), parsed.data)) }, { status: 201 });
  } catch (error) {
    if (error instanceof GroupChatError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return apiError(error, "No se pudo crear el grupo.");
  }
}
