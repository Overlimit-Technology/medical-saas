import type {
  ConsultationBootstrap,
  ConsultationClosureInput,
  ConsultationClosureResult,
  ConsultationDraft,
  ConsultationStartInput,
  ConsultationVisit,
  PatientBackgroundData,
} from "../entities/Consultation";
import type { FreeDay, FreeSlot } from "@/lib/clinical/closure";

export interface ConsultationsRepository {
  /** Todo lo que la consola necesita para abrirse, en una sola ida al servidor. */
  getConsultation(appointmentId: string): Promise<ConsultationBootstrap>;
  /** Abre el encuentro, o devuelve el ya abierto si el profesional vuelve a entrar. */
  startConsultation(appointmentId: string, input: ConsultationStartInput): Promise<ConsultationVisit>;
  /** Guarda los antecedentes generales del paciente de la cita. */
  saveBackground(appointmentId: string, data: Omit<PatientBackgroundData, "updatedAt">): Promise<{ updatedAt: string }>;
  /** Cambia el tipo sin perder lo escrito. Devuelve lo que pasó a la nota. */
  changeType(appointmentId: string, attentionTypeKey: string): Promise<{ moved: string[] }>;
  /** Sale de una atención en la que no se escribió nada. */
  leave(appointmentId: string): Promise<void>;
  /** La persona no vino. */
  noShow(appointmentId: string): Promise<void>;
  /** Horas libres para el próximo control desde una fecha, y la más parecida a la de hoy. */
  freeSlots(appointmentId: string, query: { from: string; minutes: number }): Promise<{ days: FreeDay[]; suggested: FreeSlot | null }>;
  /** Las horas de un plan de sesiones completo. */
  planSessions(appointmentId: string, query: { from: string; minutes: number; total: number; every: number }): Promise<FreeSlot[]>;
  /** Diagnósticos que este profesional repite. */
  usedDiagnoses(): Promise<Array<{ text: string; code: string }>>;
  /** Guarda el borrador. Idempotente: reemplaza el valor de cada clave enviada. */
  saveDraft(appointmentId: string, draft: ConsultationDraft): Promise<{ savedAt: string }>;
  /** Cierra la consulta y ejecuta lo acordado: control, plan y cobro. */
  closeConsultation(
    appointmentId: string,
    input: ConsultationClosureInput
  ): Promise<ConsultationClosureResult>;
}
