import { prisma } from "@/lib/prisma";
import { addDaysToDateString, chileStartOfDay } from "@/lib/chileTime";
import { publish } from "@/server/realtime/bus";
import { AuditService } from "@/server/audit/AuditService";
import { readActionToken, type ActionLinkPayload } from "@/server/appointments/actionLink";

/**
 * PA02 · Lo que el paciente puede hacer desde el enlace del recordatorio: ver sus citas de ese día, confirmarlas o
 * cancelarlas (hasta que empiecen). Cada respuesta cambia la cita, queda en auditoría con el canal por el que llegó
 * el recordatorio y avisa a la agenda en tiempo real.
 */
export class AppointmentActionError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "AppointmentActionError";
  }
}

export const EXPIRED_LINK = "Este enlace ya no está vigente. Si necesitas algo de tu cita, escríbenos o llámanos.";

export type PublicAppointment = {
  id: string;
  startAt: string;
  endAt: string;
  status: string;
  confirmedVia: string | null;
  doctorName: string;
  canAct: boolean;
};

function payloadOrThrow(token: string, now: Date): ActionLinkPayload {
  const payload = readActionToken(token, now.getTime());
  if (!payload) throw new AppointmentActionError(EXPIRED_LINK, 404);
  return payload;
}

async function dayAppointments(payload: ActionLinkPayload) {
  const from = chileStartOfDay(payload.d);
  const to = chileStartOfDay(addDaysToDateString(payload.d, 1));
  return prisma.appointment.findMany({
    where: { clinicId: payload.c, patientId: payload.p, startAt: { gte: from, lt: to } },
    orderBy: { startAt: "asc" },
    select: {
      id: true,
      startAt: true,
      endAt: true,
      status: true,
      confirmedVia: true,
      doctor: { select: { profile: { select: { firstName: true, lastName: true } } } },
    },
  });
}

const actionable = (a: { status: string; startAt: Date }, now: Date) => (a.status === "SCHEDULED" || a.status === "CONFIRMED") && a.startAt > now;

export async function loadActionPage(token: string, now = new Date()) {
  const payload = payloadOrThrow(token, now);
  const [clinic, patient, items] = await Promise.all([
    prisma.clinic.findUnique({ where: { id: payload.c }, select: { name: true, phone: true, address: true, isActive: true } }),
    prisma.patient.findFirst({ where: { id: payload.p, clinicId: payload.c }, select: { firstName: true } }),
    dayAppointments(payload),
  ]);
  if (!clinic?.isActive || !patient) throw new AppointmentActionError(EXPIRED_LINK, 404);
  return {
    clinic: { name: clinic.name, phone: clinic.phone, address: clinic.address },
    patientFirstName: patient.firstName,
    appointments: items.map<PublicAppointment>((a) => ({
      id: a.id,
      startAt: a.startAt.toISOString(),
      endAt: a.endAt.toISOString(),
      status: a.status,
      confirmedVia: a.confirmedVia,
      doctorName: [a.doctor.profile?.firstName ?? "", a.doctor.profile?.lastName ?? ""].join(" ").trim() || "Profesional",
      canAct: actionable(a, now),
    })),
  };
}

/** Canal por el que llegó el último recordatorio a este paciente (para la marca «Confirmó por …»). */
async function reminderChannel(clinicId: string, patientId: string): Promise<"whatsapp" | "email" | "link"> {
  const last = await prisma.outboundMessage.findFirst({
    where: { clinicId, patientId, purpose: "recordatorio", status: { in: ["SENT", "DELIVERED", "READ"] } },
    orderBy: { createdAt: "desc" },
    select: { channel: true },
  });
  return last?.channel === "whatsapp" || last?.channel === "email" ? last.channel : "link";
}

export const VIA_LABEL: Record<string, string> = { whatsapp: "WhatsApp", email: "correo", link: "el enlace", reception: "recepción" };

export async function actOnAppointment(token: string, appointmentId: string, action: "confirm" | "cancel", meta: { ip?: string | null; userAgent?: string | null } = {}, now = new Date()) {
  const payload = payloadOrThrow(token, now);
  const items = await dayAppointments(payload);
  const appt = items.find((a) => a.id === appointmentId);
  if (!appt) throw new AppointmentActionError("No encontramos esa cita.", 404);
  if (!actionable(appt, now)) {
    throw new AppointmentActionError(appt.status === "CANCELLED" ? "Esta cita ya está cancelada." : "Esta cita ya no se puede cambiar desde el enlace. Escríbenos o llámanos.", 409);
  }
  const via = await reminderChannel(payload.c, payload.p);

  if (action === "confirm") {
    if (appt.status === "CONFIRMED") return { status: "CONFIRMED" as const, changed: false };
    const r = await prisma.appointment.updateMany({ where: { id: appt.id, status: "SCHEDULED" }, data: { status: "CONFIRMED", confirmedAt: now, confirmedVia: via } });
    if (!r.count) throw new AppointmentActionError("La cita cambió recién. Vuelve a abrir el enlace.", 409);
  } else {
    const r = await prisma.appointment.updateMany({
      where: { id: appt.id, status: { in: ["SCHEDULED", "CONFIRMED"] }, startAt: { gt: now } },
      data: { status: "CANCELLED", cancelledAt: now, cancelledVia: via },
    });
    if (!r.count) throw new AppointmentActionError("La cita cambió recién. Vuelve a abrir el enlace.", 409);
  }

  await AuditService.record({
    clinicId: payload.c,
    actorId: null,
    actorName: "Paciente",
    module: "agenda",
    action: action === "confirm" ? "appointment_confirmed_by_patient" : "appointment_cancelled_by_patient",
    entityType: "appointment",
    entityId: appt.id,
    summary: `${action === "confirm" ? "Confirmó" : "Canceló"} por ${VIA_LABEL[via]}`,
    detail: `via=${via}`,
    ip: meta.ip ?? null,
    userAgent: meta.userAgent ?? null,
  });
  await publish(payload.c, "appointments", appt.id);
  return { status: action === "confirm" ? ("CONFIRMED" as const) : ("CANCELLED" as const), changed: true, via };
}
