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
    const note = await LeadsService.addNote(session.clinicId, params.id, body.text.trim());
    return NextResponse.json({ ok: true, item: { id: note.id, text: note.text, createdAt: note.createdAt.toISOString() } });
  } catch (e: unknown) {
    return apiError(e, "Error al agregar nota.");
  }
}
