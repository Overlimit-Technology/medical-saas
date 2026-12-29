import { professionalName } from "@/lib/people/professionalName";
import type { BadgeTone } from "@/presentation/ui";
import { chileDateString } from "@/lib/chileTime";
import { VISIT_LABEL, VISIT_TONE, visitStage, type VisitStage } from "@/lib/agenda/visitState";
import type { Area } from "@/lib/booking/areas";
import type { WeekHours } from "@/lib/clinic/hours";
import type { OwnHours } from "@/lib/clinic/ownHours";

export type AgendaStatus = "SCHEDULED" | "CONFIRMED" | "COMPLETED" | "NO_SHOW" | "CANCELLED";

export type AgendaAppointment = {
  id: string;
  startAt: string;
  endAt: string;
  status: AgendaStatus;
  paymentStatus: "PENDING" | "PAID" | "WAIVED";
  arrivedAt: string | null;
  calledAt?: string | null;
  inAttentionAt?: string | null;
  delayMinutes: number | null;
  notes: string | null;
  doctorId: string;
  boxId: string;
  patientId: string;
  patient: { id: string; firstName: string; lastName: string; run?: string; phone?: string | null };
  doctor: { id: string; email: string; profile: { firstName: string; lastName: string } | null };
  box: { id: string; name: string };
  /** A qué viene. */
  treatment?: { id: string; name: string } | null;
  treatmentPlan: { name: string; sessionIndex: number | null; totalSessions: number } | null;
  /** Sobrecupo: cita agendada a propósito encima de otra del mismo profesional o box. */
  isOverbook?: boolean;
  /** PA02: por dónde confirmó o canceló ("whatsapp", "email", "link", "reception"). */
  confirmedVia?: string | null;
  cancelledVia?: string | null;
  /** PA15: el paciente cambió la hora desde el enlace o el portal. */
  rescheduledVia?: string | null;
  /** PA17: participante de una sesión grupal (se dibuja dentro del bloque de la sesión). */
  groupSessionId?: string | null;
  /** PA11: salas y equipos que reserva la cita. */
  resources?: { id: string; name: string; kind: string }[];
  /** PA08: con enlace, es por videollamada. */
  videoLink?: string | null;
};

const VIA: Record<string, string> = { whatsapp: "por WhatsApp", email: "por correo", link: "por el enlace", portal: "por el portal" };
/** «Confirmó por WhatsApp» cuando lo hizo el paciente; null si fue recepción o no se sabe. */
export const patientVia = (via: string | null | undefined) => (via && VIA[via] ? VIA[via] : null);

export type AgendaContext = {
  clinicName: string;
  /** Apertura más temprana y cierre más tarde de la semana. */
  openingTime: string;
  closingTime: string;
  /** Horario de cada día (0 domingo … 6 sábado); null = no se atiende. */
  week?: WeekHours;
  boxes: { id: string; name: string; maintenance?: boolean }[];
  /** PA11: salas y equipos reservables de la sede (los boxes van aparte). */
  resources?: { id: string; name: string; kind: "ROOM" | "EQUIPMENT"; status: "ACTIVE" | "MAINTENANCE"; overdue?: boolean }[];
  /** `hours`: sus días y horas (null = los de la clínica). `minutes`: cuánto duran sus citas (null = lo de la clínica). */
  doctors: { id: string; name: string; profession: string | null; area: Area; hours: OwnHours | null; minutes: number | null; /** Su enlace fijo de videollamada. */ videoLink?: string | null }[];
  /** Cuánto dura una cita en la clínica. */
  visitMinutes: number;
  /** A qué puede venir la persona. `area`: quién lo hace (null = cualquiera). */
  treatments: { id: string; name: string; price: number; area: string | null }[];
  me: { id: string; role: string };
  /** Vacaciones aprobadas (días AAAA-MM-DD, inclusive): bloquean el carril del profesional. */
  vacations: { userId: string; startDate: string; endDate: string }[];
  /** PA01: feriados y cierres de la sede (no se agenda; la agenda muestra el nombre). */
  closedDays?: { date: string; name: string; kind: "holiday" | "closure" | "weekday" }[];
  /** PA01: citas vigentes en esos días (próximos 180), para moverlas. */
  closedConflicts?: { id: string; startAt: string; patientName: string; doctorName: string; closedName: string }[];
  can: { edit: boolean; caja: boolean; patients: boolean; clinical: boolean; attend: boolean };
};

/** PA17: sesión grupal (bloque de la agenda con cupo); cada inscrito tiene su propia cita. */
export type AgendaGroupSession = {
  id: string;
  title: string;
  doctorId: string;
  doctorName: string;
  boxId: string;
  boxName: string;
  startAt: string;
  endAt: string;
  capacity: number;
  notes: string | null;
  /** F-017: los cupos libres se ofrecen en la reserva online. */
  onlineBooking: boolean;
  seatsLeft: number;
  participants: { appointmentId: string; patientId: string; patientName: string; status: string; paymentStatus: string; arrived: boolean }[];
};

/** Una fecha de un evento de la clínica: ocupa su sala y a quien lo dirige (ver /eventos). */
export type AgendaEventBlock = {
  eventId: string;
  title: string;
  boxId: string | null;
  hostId: string | null;
  startAt: string;
  endAt: string;
};

export type AgendaView = "dia" | "semana" | "mes";
export type LaneMode = "profesional" | "box" | "recurso";

/** Estado visible: el mismo de toda la app, más lo que solo importa en la Agenda (por dónde avisó, si viene tarde). */
export type VisibleState = { key: VisitStage | "LATE" | "UNCLOSED"; label: string; tone: BadgeTone };

export const STATUS_FILTERS: { key: string; label: string; match: (a: AgendaAppointment) => boolean }[] = [
  { key: "todas", label: "Todas", match: (a) => a.status !== "CANCELLED" },
  { key: "porconfirmar", label: "Por confirmar", match: (a) => a.status === "SCHEDULED" },
  { key: "confirmadas", label: "Confirmadas", match: (a) => a.status === "CONFIRMED" },
  { key: "llegaron", label: "Llegaron", match: (a) => Boolean(a.arrivedAt) && (a.status === "SCHEDULED" || a.status === "CONFIRMED") },
  { key: "atendidas", label: "Atendidas", match: (a) => a.status === "COMPLETED" },
  { key: "novinieron", label: "No vinieron", match: (a) => a.status === "NO_SHOW" },
  { key: "canceladas", label: "Canceladas", match: (a) => a.status === "CANCELLED" },
];

export function visibleState(a: AgendaAppointment, now: Date): VisibleState {
  const key = visitStage(a);
  const state = { key, label: VISIT_LABEL[key] as string, tone: VISIT_TONE[key] };
  if (key === "CANCELLED") return patientVia(a.cancelledVia) ? { ...state, label: `Canceló ${patientVia(a.cancelledVia)}` } : state;
  // Llegó otro día y nadie cerró su atención: no sigue «En atención» para siempre.
  if (key === "WAITING" || key === "CALLED" || key === "IN_ATTENTION") return chileDateString(new Date(a.startAt)) < chileDateString(now) ? { key: "UNCLOSED", label: "Sin cerrar", tone: "warning" } : state;
  if ((key === "SCHEDULED" || key === "CONFIRMED") && a.delayMinutes) return { key: "LATE", label: `Llega ${a.delayMinutes} min tarde`, tone: "warning" };
  if (key === "CONFIRMED") {
    // PA15: si el paciente cambió la hora, eso es lo que recepción necesita ver.
    if (patientVia(a.rescheduledVia)) return { ...state, label: `Reagendó ${patientVia(a.rescheduledVia)}` };
    if (patientVia(a.confirmedVia)) return { ...state, label: `Confirmó ${patientVia(a.confirmedVia)}` };
  }
  return state;
}

export const patientName = (a: Pick<AgendaAppointment, "patient">) => `${a.patient.firstName} ${a.patient.lastName}`.trim();
export const doctorName = (a: Pick<AgendaAppointment, "doctor">) => professionalName(a.doctor);
