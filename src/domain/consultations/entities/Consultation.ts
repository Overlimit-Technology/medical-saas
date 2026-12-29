/**
 * Consulta clinica ("Iniciar cita").
 *
 * Una consulta es la sesion de trabajo que el profesional abre sobre una cita
 * agendada. No introduce tablas nuevas: se apoya en tres entidades existentes.
 *
 *   ClinicalVisit  -> el encuentro en si (cuando se abrio, quien atiende).
 *   Observation    -> cada dato clinico capturado, narrativo o medido. Mientras
 *                     la consulta sigue abierta viven como PRELIMINARY, asi el
 *                     borrador sobrevive a un refresh o a un cambio de equipo;
 *                     al cerrar la consulta pasan a FINAL de una sola vez.
 *   ClinicalRecord -> las fichas por plantilla, que conservan su flujo propio.
 */

import type { AttentionTypeDef, SpecialtyKey } from "@/lib/clinical/attentionTypes";
import type { AttentionCopy } from "@/lib/clinical/attentionCopy";
import type { Closure, FreeSlot } from "@/lib/clinical/closure";

/** Secciones narrativas de la consulta. Se guardan como Observation STRING. */
export type ConsultationSectionKey =
  | "chiefComplaint"
  | "anamnesis"
  | "allergies"
  | "currentMedication"
  | "physicalExam"
  | "diagnosis"
  | "diagnosisCode"
  | "differential"
  | "procedures"
  | "prescription"
  | "indications"
  | "carePlan"
  | "aiNotes"
  | "referral"
  | "privateNote";

/** Mediciones de la consulta. Se guardan como Observation QUANTITY con LOINC. */
export type ConsultationVitalKey =
  | "systolicBp"
  | "diastolicBp"
  | "heartRate"
  | "respiratoryRate"
  | "temperature"
  | "oxygenSaturation"
  | "weight"
  | "height"
  | "painScale"
  | "glucose";

/** Borrador editable. Todo se transporta como texto y se castea al persistir. */
export type ConsultationDraft = {
  sections: Partial<Record<ConsultationSectionKey, string>>;
  vitals: Partial<Record<ConsultationVitalKey, string>>;
  /** Campos del tipo de atencion y de la nota (SOAP, DAP, BIRP o libre), por id de campo. */
  blocks?: Record<string, string>;
  /** Lo acordado para después (control, sesiones, derivación). */
  closure?: Partial<Closure>;
};

/** Antecedentes generales del paciente: se arrastran a todas las fichas y se editan en cualquiera. */
export type PatientBackgroundData = {
  allergies: string;
  diseases: string;
  medications: string;
  surgeries: string;
  /** Lo que no se le debe hacer. En la sala se ve siempre, junto a las alergias. */
  contraindications?: string;
  updatedAt: string | null;
};

export type ConsultationAttention = {
  specialty: SpecialtyKey;
  /** Tarjetas del profesional en su orden, con las ocultas marcadas. */
  types: Array<AttentionTypeDef & { hidden: boolean; position: number; editable: boolean }>;
  /** Tipo con que se abrio la consulta (si ya se inicio). */
  selected: AttentionTypeDef | null;
  /** Tarjeta sugerida: la que preselecciono recepcion o la mas probable. */
  suggestedKey: string | null;
  preselectedKey: string | null;
};

/** Ultimo valor de un campo en atenciones anteriores, para mostrar "antes" al lado. */
export type PreviousFieldValue = { value: string; at: string };

export type ConsultationConsent = {
  id: string;
  signerName: string;
  grantedAt: string;
} | null;

export type ConsultationVisit = {
  id: string;
  startedAt: string;
  /** Una consulta se considera cerrada cuando ya no quedan datos PRELIMINARY. */
  isClosed: boolean;
};

export type ConsultationPatient = {
  id: string;
  firstName: string;
  lastName: string;
  secondLastName: string | null;
  fullName: string;
  run: string;
  birthDate: string | null;
  age: number | null;
  gender: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  occupation: string | null;
  healthInsurance: string | null;
  legalGuardianName: string | null;
  legalGuardianRun: string | null;
  createdAt: string;
};

export type ConsultationAppointment = {
  id: string;
  startAt: string;
  endAt: string;
  status: "SCHEDULED" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW";
  paymentStatus: "PENDING" | "PAID" | "WAIVED";
  notes: string | null;
  arrivedAt: string | null;
  delayMinutes: number | null;
  doctorId: string;
  doctorName: string;
  /** Para la firma del documento. */
  doctorRut: string | null;
  doctorSpecialty: string | null;
  doctorSignatureUrl: string | null;
  clinicName: string;
  boxId: string;
  boxName: string;
  /** PA08: si es por videollamada, el enlace. */
  videoLink: string | null;
  /** A qué viene, según se agendó. */
  service: string | null;
  treatmentPlan: {
    id: string;
    name: string;
    sessionIndex: number | null;
    totalSessions: number;
  } | null;
  paymentEntry: {
    id: string;
    status: "PENDING" | "PAID" | "WAIVED";
    amount: number;
    notes: string | null;
    treatment: { id: string; name: string; price: number };
  } | null;
};


/** Una medicion previa, para mostrar la variacion respecto de hoy. */
export type ConsultationVitalReading = {
  value: number;
  unit: string | null;
  effectiveAt: string;
};

/** Consulta anterior del paciente, resumida para la linea de tiempo. */
export type ConsultationTimelineEntry = {
  /** Área de salud mental si la nota es reservada para quien mira: se ve que existió, no lo que dice. */
  reserved?: string | null;
  id: string;
  startedAt: string;
  appointmentId: string | null;
  doctorId: string;
  doctorName: string;
  /** Tipo de atencion con que se abrio (ej. "nutricion.control"); null en las antiguas. */
  attentionTypeKey: string | null;
  attentionName: string | null;
  /** Firmada: se puede abrir su documento. */
  signed: boolean;
  chiefComplaint: string | null;
  diagnosis: string | null;
  indications: string | null;
};

export type ConsultationPlanSummary = {
  id: string;
  name: string;
  status: "ACTIVE" | "COMPLETED" | "CANCELLED";
  totalSessions: number;
  completedSessions: number;
  nextSessionAt: string | null;
};

export type ConsultationTreatmentEntry = {
  id: string;
  name: string;
  performedAt: string;
  amount: number | null;
  paymentStatus: "PENDING" | "PAID" | "WAIVED" | null;
};

export type ConsultationRecordSummary = {
  id: string;
  templateName: string;
  createdAt: string;
  doctorName: string;
  belongsToThisAppointment: boolean;
};

export type ConsultationHistory = {
  /** Consultas previas, de la mas reciente a la mas antigua. */
  timeline: ConsultationTimelineEntry[];
  /** Ultimo valor conocido de cada signo vital, de cualquier consulta anterior. */
  lastVitals: Partial<Record<ConsultationVitalKey, ConsultationVitalReading>>;
  /** Alergias y farmacos arrastrados desde la ultima consulta que los registro. */
  carriedAllergies: string | null;
  carriedMedication: string | null;
  plans: ConsultationPlanSummary[];
  treatments: ConsultationTreatmentEntry[];
  records: ConsultationRecordSummary[];
  totalVisits: number;
  lastVisitAt: string | null;
  upcomingAppointments: Array<{
    id: string;
    startAt: string;
    doctorName: string;
    boxName: string;
  }>;
};

export type ConsultationCatalog = {
  treatments: Array<{ id: string; name: string; price: number }>;
  boxes: Array<{ id: string; name: string }>;
};

export type ConsultationBootstrap = {
  /** IA en la ficha (dictado, resumen, nota sugerida). La activa un administrador en Configuracion. */
  clinicalAi: { enabled: boolean };
  appointment: ConsultationAppointment;
  patient: ConsultationPatient;
  visit: ConsultationVisit | null;
  draft: ConsultationDraft;
  /** Secciones que puso el sistema (motivo de la reserva, alergias): se guardan con el primer cambio. */
  prefilled: ConsultationSectionKey[];
  /** Versión guardada que se está viendo: si otra persona escribe después, se avisa. */
  version: number;
  /** Lo que se había elegido para después de la atención. */
  closure: Partial<Closure> | null;
  history: ConsultationHistory;
  catalog: ConsultationCatalog;
  attention: ConsultationAttention;
  background: PatientBackgroundData;
  /** Alergias leídas de un solo lugar, igual que en la receta y en el documento. */
  allergies: ConsultationAllergies;
  /** Recetas de esta cita; las anuladas no salen en el documento. */
  prescriptions: ConsultationPrescription[];
  /** Lo ya firmado sobre esta misma cita, de lo más nuevo a lo más antiguo. */
  signed: Array<{ visitId: string; signedAt: string }>;
  previousFields: Record<string, PreviousFieldValue>;
  consent: ConsultationConsent;
};

/** recorded = tiene; none = se preguntó y no tiene; missing = nadie lo ha anotado; unreadable = no se pudo leer. */
export type ConsultationAllergies = { text: string; status: "recorded" | "none" | "missing" | "unreadable" };

export type ConsultationPrescription = { text: string; voided: boolean };

export type ConsultationStartInput = {
  attentionTypeKey: string;
  /** Consentimiento informado de la atencion, cuando el paciente aun no tiene uno vigente. */
  consent?: { signerName: string } | null;
};

/** Control unico: "vuelve en X". */
export type ConsultationFollowUpSingle = {
  mode: "single";
  startAt: string;
  durationMinutes: number;
  boxId: string;
  notes: string | null;
};

/** Serie de sesiones: "plan de N citas cada X dias". */
export type ConsultationFollowUpPlan = {
  mode: "plan";
  name: string;
  startAt: string;
  durationMinutes: number;
  boxId: string;
  totalSessions: number;
  frequencyDays: number;
  treatmentIds: string[];
  /** Horas elegidas entre las libres. */
  sessions?: FreeSlot[];
  notes: string | null;
};

export type ConsultationFollowUp = ConsultationFollowUpSingle | ConsultationFollowUpPlan;

export type ConsultationCharge = {
  treatmentId: string;
  amount: number;
  status: "PENDING" | "PAID" | "WAIVED";
  notes: string | null;
};

export type ConsultationClosureInput = {
  /** La atención que se está firmando: un segundo clic no puede cerrar otra. */
  visitId?: string | null;
  draft: ConsultationDraft;
  followUp: ConsultationFollowUp | null;
  charge: ConsultationCharge | null;
  /** Como termino la cita. NO_SHOW cierra sin exigir contenido clinico. */
  outcome: "COMPLETED" | "NO_SHOW";
};

export type ConsultationClosureResult = {
  patientId?: string;
  appointmentStatus: ConsultationAppointment["status"];
  closedAt: string;
  followUpAppointmentId: string | null;
  createdPlanId: string | null;
  chargeRegistered: boolean;
  warnings: string[];
  /** Copia de lo firmado, tal como quedó guardada. null si el paciente no vino. */
  document: AttentionCopy | null;
};
