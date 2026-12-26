import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession } from "@/server/auth/requireSession";
import { GroupChatError, GroupChatService } from "@/server/chat/GroupChatService";

export const dynamic = "force-dynamic";

/** POST · salir del grupo. */
export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    await GroupChatService.leave({ clinicId: session.clinicId, userId: session.userId, role: session.role }, params.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof GroupChatError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return apiError(error, "No se pudo salir del grupo.");
  }
}
