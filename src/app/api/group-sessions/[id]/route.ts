import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { GroupSessionService } from "@/server/group-sessions/GroupSessionService";
import { SalaAccess } from "@/server/sala/SalaAccess";
import { groupFail } from "@/server/group-sessions/http";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  capacity: z.number().int().min(2).max(50).optional(),
  startAt: z.string().datetime().optional(),
  endAt: z.string().datetime().optional(),
  doctorId: z.string().min(1).max(64).optional(),
  boxId: z.string().min(1).max(64).optional(),
  notes: z.string().max(500).nullish(),
  // F-017: cupos libres en la reserva online.
  onlineBooking: z.boolean().optional(),
});

/** PA17 · PATCH: nombre, cupo, hora, profesional o box (mover la sesión mueve las citas de todos). */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "AGENDA", "edit");
    requireRole(session, ["ADMIN"], ["AGENDA"]);
    const parsed = patchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const d = parsed.data;
    await SalaAccess.assertCanReassign(session, { groupSessionId: params.id }, { doctorId: d.doctorId, startAt: d.startAt ? new Date(d.startAt) : undefined });
    const r = await GroupSessionService.update(
      session.clinicId,
      params.id,
      { ...d, startAt: d.startAt ? new Date(d.startAt) : undefined, endAt: d.endAt ? new Date(d.endAt) : undefined },
      session.userId,
    );
    return NextResponse.json({ ok: true, ...r });
  } catch (error) {
    return groupFail(error, "No se pudo guardar la sesión.");
  }
}

/** PA17 · DELETE {reason?}: cancela la sesión y las citas de los inscritos, y les avisa. */
export async function DELETE(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "AGENDA", "edit");
    requireRole(session, ["ADMIN"], ["AGENDA"]);
    const body = (await req.json().catch(() => null)) as { reason?: unknown } | null;
    const reason = typeof body?.reason === "string" ? body.reason.slice(0, 300) : null;
    return NextResponse.json({ ok: true, ...(await GroupSessionService.cancel(session.clinicId, params.id, session.userId, reason)) });
  } catch (error) {
    return groupFail(error, "No se pudo cancelar la sesión.");
  }
}
