import { NextResponse } from "next/server";
import { z } from "zod";
import { chileDateString, formatChileTime } from "@/lib/chileTime";
import { prisma } from "@/lib/prisma";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { freeDays, planSessions, todayOrLater } from "@/server/consultations/followUpSlots";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  minutes: z.coerce.number().int().min(5).max(480).default(30),
  near: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  total: z.coerce.number().int().min(2).max(90).optional(),
  every: z.coerce.number().int().min(1).max(60).default(7),
});

/** Horas libres para el próximo control; con `total`, las de un plan de sesiones completo. Nada clínico: solo la agenda. */
export async function GET(req: Request, props: { params: Promise<{ appointmentId: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["DOCTOR"]);
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Elige una fecha válida." }, { status: 400 });

    const appointment = await prisma.appointment.findFirst({
      where: { id: params.appointmentId, clinicId: session.clinicId, doctorId: session.userId },
      select: { patientId: true, boxId: true, startAt: true },
    });
    if (!appointment) throw new Error("Cita no encontrada.");
    const { from, minutes, near, total, every } = parsed.data;
    const search = {
      clinicId: session.clinicId,
      doctorId: session.userId,
      patientId: appointment.patientId,
      boxId: appointment.boxId,
      minutes,
      from: todayOrLater(from ?? chileDateString(new Date())),
      near: near ?? formatChileTime(appointment.startAt),
    };
    const item = total ? { sessions: await planSessions({ ...search, total, every }) } : await freeDays(search);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return clinicalError(error, "No se pudieron buscar horas libres.");
  }
}
