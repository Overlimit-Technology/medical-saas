import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireClinicSession } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { apiError } from "@/server/http/apiError";
import { AuditService } from "@/server/audit/AuditService";
import { publish } from "@/server/realtime/bus";

const schema = z.object({ action: z.enum(["call", "start", "back"]) });

/**
 * POST /api/appointments/[id]/stage -> el profesional llama al paciente ("call"), lo pasa a
 * atención ("start") o lo devuelve a la sala ("back"). Recepción lo ve al instante.
 * Solo el profesional de la cita o el Administrador; la cita debe ser de la sede y el paciente haber llegado.
 */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "AGENDA", "edit");
    const admin = session.role === "ADMIN" || session.isSuperAdmin === true;
    if (!admin && session.role !== "DOCTOR") throw new Error("Acceso denegado.");
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Acción inválida." }, { status: 400 });

    const appt = await prisma.appointment.findFirst({
      where: { id: params.id, clinicId: session.clinicId, ...(admin ? {} : { doctorId: session.userId }) },
      select: { id: true, status: true, arrivedAt: true, calledAt: true },
    });
    if (!appt) return NextResponse.json({ ok: false, error: "Cita no encontrada." }, { status: 404 });
    if (appt.status === "CANCELLED" || appt.status === "COMPLETED" || appt.status === "NO_SHOW") {
      return NextResponse.json({ ok: false, error: "Esta cita ya está cerrada." }, { status: 409 });
    }
    if (!appt.arrivedAt && parsed.data.action !== "back") {
      return NextResponse.json({ ok: false, error: "El paciente todavía no llega: recepción debe marcar su llegada." }, { status: 409 });
    }

    const now = new Date();
    const data =
      parsed.data.action === "call"
        ? { calledAt: now, inAttentionAt: null }
        : parsed.data.action === "start"
          ? { calledAt: appt.calledAt ?? now, inAttentionAt: now }
          : { calledAt: null, inAttentionAt: null };
    await prisma.appointment.update({ where: { id: appt.id }, data });
    await AuditService.log(`appointment.stage.${parsed.data.action}`, session.userId, `appointment=${appt.id}`);
    await publish(session.clinicId, "waiting-room", appt.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, "No se pudo actualizar la sala de espera.");
  }
}
