import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession } from "@/server/auth/requireSession";
import { GroupChatError, GroupChatService } from "@/server/chat/GroupChatService";

export const dynamic = "force-dynamic";

/** PATCH {name?, memberIds?, archive?} · cambia el grupo (quien lo creó o un administrador). */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const parsed = z
      .object({ name: z.string().max(120).optional(), memberIds: z.array(z.string().min(1)).max(100).optional(), archive: z.boolean().optional() })
      .safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    await GroupChatService.update({ clinicId: session.clinicId, userId: session.userId, role: session.role }, params.id, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof GroupChatError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return apiError(error, "No se pudo actualizar el grupo.");
  }
}
