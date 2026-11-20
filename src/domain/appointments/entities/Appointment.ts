export type Appointment = {
  id: string;
  patientId: string;
  doctorId: string;
  boxId: string;
  treatmentPlanId?: string | null;
  planSessionIndex?: number | null;
  startAt: string;
  endAt: string;
  status: "SCHEDULED" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW";
  paymentStatus: "PENDING" | "PAID" | "WAIVED";
  notes?: string | null;
  /** Tipo de atencion que dejo elegido recepcion al agendar. */
  attentionTypeKey?: string | null;
  /** Sobrecupo: cita extra agendada encima de una hora ya ocupada del profesional. */
  isOverbook?: boolean;
  treatmentPlan?: {
    id: string;
    name: string;
    status: "ACTIVE" | "COMPLETED" | "CANCELLED";
    startsAt: string;
    endsAt?: string | null;
    sessionIndex: number | null;
    totalSessions: number;
    treatments: Array<{
      id: string;
      name: string;
      price: number;
      position: number;
    }>;
  } | null;
  paymentEntry?: {
    id: string;
    recordedAt: string;
    status: "PENDING" | "PAID" | "WAIVED";
    amount: number;
    notes?: string | null;
    treatment: {
      id: string;
      name: string;
      price: number;
    };
  } | null;
  patient: {
    id: string;
    firstName: string;
    lastName: string;
    email?: string | null;
    phone?: string | null;
  };
  doctor: { profile?: { firstName: string; lastName: string } | null };
  box: { name: string };
};

/** Estado de llegada de una cita en la sala de espera de recepcion. */
export type AppointmentArrival = {
  id: string;
  arrivedAt: string | null;
  delayMinutes: number | null;
  arrivalNotifiedAt: string | null;
};

/**
 * El horario choca solo con el profesional o el box y la clinica permite sobrecupos:
 * la agenda puede reintentar marcando la cita como sobrecupo.
 */
export class AppointmentOverbookableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AppointmentOverbookableError";
  }
}
