import { prisma } from "@/lib/prisma";
import { addDaysToDateString, chileStartOfDay } from "@/lib/chileTime";
import { readActionToken, type ActionLinkPayload } from "@/server/appointments/actionLink";
import { SelfService, SelfServiceError, allowedActions, selfServiceRules, VIA_LABEL } from "@/server/appointments/SelfService";
import { videoLinkForPatient } from "@/lib/agenda/videoCall";
import { professionalName } from "@/lib/people/professionalName";

/**
 * PA02 · Lo que el paciente puede hacer desde el enlace del recordatorio: ver sus citas de ese día, confirmarlas,
 * cancelarlas o cambiarlas de hora (PA15). Las reglas (plazos, auditoría, tiempo real, alerta a recepción) viven en
 * `SelfService`; aquí solo se valida el enlace y que la cita sea de ese paciente y de ese día.
 */
export { SelfServiceError as AppointmentActionError, VIA_LABEL };
const AppointmentActionError = SelfServiceError;

export const EXPIRED_LINK = "Este enlace ya no está vigente. Si necesitas algo de tu cita, escríbenos o llámanos.";

export type PublicAppointment = {
  id: string;
  startAt: string;
  endAt: string;
  status: string;
  confirmedVia: string | null;
  doctorName: string;
  /** Hay algo que hacer (al menos confirmar). */
  canAct: boolean;
  canCancel: boolean;
  canReschedule: boolean;
  /** PA08: solo si es por videollamada y todavía sirve. */
  videoLink: string | null;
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
      videoLink: true,
      doctor: { select: { profile: { select: { firstName: true, lastName: true } } } },
    },
  });
}

export async function loadActionPage(token: string, now = new Date()) {
  const payload = payloadOrThrow(token, now);
  const [clinic, patient, items, rules] = await Promise.all([
    prisma.clinic.findUnique({ where: { id: payload.c }, select: { name: true, phone: true, address: true, isActive: true } }),
    prisma.patient.findFirst({ where: { id: payload.p, clinicId: payload.c }, select: { firstName: true } }),
    dayAppointments(payload),
    selfServiceRules(payload.c),
  ]);
  if (!clinic?.isActive || !patient) throw new AppointmentActionError(EXPIRED_LINK, 404);
  return {
    clinic: { name: clinic.name, phone: clinic.phone, address: clinic.address },
    patientFirstName: patient.firstName,
    rules: { cancelHours: rules.cancelHours, rescheduleHours: rules.rescheduleHours },
    appointments: items.map<PublicAppointment>((a) => {
      const allowed = allowedActions(a, rules, now);
      return {
        id: a.id,
        startAt: a.startAt.toISOString(),
        endAt: a.endAt.toISOString(),
        status: a.status,
        confirmedVia: a.confirmedVia,
        doctorName: professionalName(a.doctor),
        canAct: allowed.confirm,
        canCancel: allowed.cancel,
        canReschedule: allowed.reschedule,
        videoLink: videoLinkForPatient(a, now),
      };
    }),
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

async function scopeFor(token: string, appointmentId: string, now: Date) {
  const payload = payloadOrThrow(token, now);
  const items = await dayAppointments(payload);
  if (!items.some((a) => a.id === appointmentId)) throw new AppointmentActionError("No encontramos esa cita.", 404);
  return { scope: { clinicId: payload.c, patientId: payload.p }, via: await reminderChannel(payload.c, payload.p) };
}

type Meta = { ip?: string | null; userAgent?: string | null; origin?: string };

export async function actOnAppointment(token: string, appointmentId: string, action: "confirm" | "cancel", meta: Meta = {}, now = new Date()) {
  const { scope, via } = await scopeFor(token, appointmentId, now);
  return action === "confirm" ? SelfService.confirm(scope, appointmentId, via, meta, now) : SelfService.cancel(scope, appointmentId, via, meta, now);
}

/** PA15 · Horas libres para cambiar la cita desde el enlace del recordatorio. */
export async function slotsFromLink(token: string, appointmentId: string, options: { fromDate?: string; doctorId?: string | null } = {}, now = new Date()) {
  const { scope } = await scopeFor(token, appointmentId, now);
  return SelfService.slots(scope, appointmentId, options, now);
}

/** PA15 · Cambiar la cita a otra hora libre desde el enlace del recordatorio. */
export async function rescheduleFromLink(token: string, appointmentId: string, input: { newStartAt: string; doctorId?: string | null }, meta: Meta = {}, now = new Date()) {
  const { scope, via } = await scopeFor(token, appointmentId, now);
  return SelfService.reschedule(scope, appointmentId, input, via, meta, now);
}
