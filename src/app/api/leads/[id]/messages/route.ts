import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { apiError } from "@/server/http/apiError";
import { LeadsService } from "@/server/leads/LeadsService";

export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "LEADS", "edit");
    requireRole(session, ["ADMIN"], "LEADS");
    const body = await req.json();
    if (!body.text?.trim()) {
      return NextResponse.json({ ok: false, error: "El texto es obligatorio." }, { status: 400 });
    }
    const msg = await LeadsService.addMessage(session.clinicId, params.id, {
      text: body.text.trim(),
      direction: body.direction || "outbound",
      channel: body.channel || "other",
    });
    return NextResponse.json({
      ok: true,
      item: {
        id: msg.id,
        text: msg.text,
        direction: msg.direction,
        channel: msg.channel,
        createdAt: msg.createdAt.toISOString(),
      },
    });
  } catch (e: unknown) {
    return apiError(e, "Error al enviar mensaje.");
  }
}
