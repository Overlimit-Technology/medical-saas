import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { GroupSessionService } from "@/server/group-sessions/GroupSessionService";
import { groupFail } from "@/server/group-sessions/http";

export const dynamic = "force-dynamic";

/** PA17 · POST {patientId} → inscribe al paciente (crea su cita dentro del cupo). */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "AGENDA", "create");
    requireRole(session, ["ADMIN"], ["AGENDA"]);
    const parsed = z.object({ patientId: z.string().min(1).max(64) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const r = await GroupSessionService.addParticipant(session.clinicId, params.id, parsed.data.patientId, session.userId);
    return NextResponse.json({ ok: true, ...r }, { status: 201 });
  } catch (error) {
    return groupFail(error, "No se pudo inscribir.");
  }
}

/** PA17 · DELETE ?appointmentId= → saca al participante (su cita queda cancelada). */
export async function DELETE(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "AGENDA", "edit");
    requireRole(session, ["ADMIN"], ["AGENDA"]);
    const appointmentId = new URL(req.url).searchParams.get("appointmentId");
    if (!appointmentId) return NextResponse.json({ ok: false, error: "Falta la cita." }, { status: 400 });
    await GroupSessionService.removeParticipant(session.clinicId, params.id, appointmentId, session.userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return groupFail(error, "No se pudo quitar al participante.");
  }
}
