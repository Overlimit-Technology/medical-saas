import type { PatientDetail as DomainPatientDetail } from "@/domain/patients/entities/Patient";

/** Sesión 7: consentimiento de comunicaciones (null = no se ha preguntado). */
export type PatientDetail = DomainPatientDetail & {
  communicationsConsent?: boolean | null;
  communicationsConsentAt?: string | null;
  interests?: unknown;
  /** 2.6: consentimiento único. */
  consentVersion?: number | null;
  consentAcceptedAt?: string | null;
  consentOrigin?: string | null;
};

export type PatientListItem = {
  id: string;
  firstName: string;
  lastName: string;
  secondLastName?: string | null;
  run: string;
  phone?: string | null;
  email?: string | null;
  createdAt: string;
  nextAppointmentAt: string | null;
  lastVisitAt: string | null;
};

export type FichaAppointment = {
  id: string;
  startAt: string;
  endAt: string;
  status: string;
  paymentStatus?: string;
  notes?: string | null;
  doctor: { profile?: { firstName: string; lastName: string } | null; email?: string };
};

export type PatientTreatmentItem = {
  id: string;
  treatmentId: string;
  treatmentName: string;
  performedAt: string;
  status: "in_progress" | "completed";
  totalPayments: number;
  paidPayments: number;
  payments: { id: string; status: string; amount: number; recordedAt: string }[];
};

export type TreatmentPlanItem = {
  id: string;
  name: string;
  status: "ACTIVE" | "COMPLETED" | "CANCELLED";
  startsAt: string;
  treatments: { id: string; name: string }[];
  sessions: { total: number; completed: number; cancelled: number; noShow: number; nextSessionAt: string | null };
};

export type PaymentItem = {
  id: string;
  recordedAt: string;
  status: "PENDING" | "PAID" | "WAIVED";
  amount: number;
  notes: string | null;
  treatment: { id: string; name: string };
};

export type ImagingStudy = {
  id: string;
  studyName: string;
  studiedAt: string;
  doctorName: string;
  status: string;
  /** Ruta autenticada del archivo (PA14); null si no tiene o si quien mira no tiene permiso clínico. */
  imageUrl: string | null;
  mimeType?: string | null;
  hasFile?: boolean;
  observation: string | null;
  /** PA14: PHOTO, XRAY, EXAM_PDF o DICOM. */
  kind?: string;
  zone?: string | null;
  treatmentPlanId?: string | null;
  /** PA18: estudio DICOM de la fila (se abre en el visor) y su resumen. */
  imagingStudyId?: string | null;
  dicom?: { modalities: string[]; seriesCount: number; instanceCount: number; status: string; shared?: boolean } | null;
  /** Última lectura del profesional. */
  reading?: { id: string; text: string; authorName: string; createdAt: string } | null;
  /** Informe en PDF que venía con el estudio. */
  reportUrl?: string | null;
  /** El paciente lo ve en su portal. */
  shared?: boolean;
  /** La subió quien está mirando. */
  mine?: boolean;
  appointmentId?: string | null;
  clinicalVisitId?: string | null;
};

export type Me = { role: string | null; permissions: string[]; isSuperAdmin: boolean };

export const fullName = (p: { firstName: string; lastName: string; secondLastName?: string | null }) =>
  [p.firstName, p.lastName, p.secondLastName ?? ""].join(" ").replace(/\s+/g, " ").trim();

export function ageFrom(birthDate?: string | null) {
  if (!birthDate) return null;
  const b = new Date(birthDate);
  if (Number.isNaN(b.getTime())) return null;
  const t = new Date();
  let age = t.getFullYear() - b.getFullYear();
  const m = t.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && t.getDate() < b.getDate())) age -= 1;
  return age;
}

export const APPOINTMENT_STATUS: Record<string, { label: string; tone: "neutral" | "accent" | "success" | "warning" | "danger" }> = {
  SCHEDULED: { label: "Por confirmar", tone: "neutral" },
  CONFIRMED: { label: "Confirmada", tone: "accent" },
  COMPLETED: { label: "Atendida", tone: "success" },
  NO_SHOW: { label: "No vino", tone: "warning" },
  CANCELLED: { label: "Cancelada", tone: "danger" },
};
