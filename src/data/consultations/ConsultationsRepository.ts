import type {
  ConsultationBootstrap,
  ConsultationClosureInput,
  ConsultationClosureResult,
  ConsultationDraft,
  ConsultationStartInput,
  ConsultationVisit,
  PatientBackgroundData,
} from "@/domain/consultations/entities/Consultation";
import type { ConsultationsRepository } from "@/domain/consultations/repositories/ConsultationsRepository";
import { NOT_IN_CARE } from "@/lib/clinical/careReasons";
import type { FreeDay, FreeSlot } from "@/lib/clinical/closure";

type ApiResponse<T> = {
  ok: boolean;
  item?: T;
  error?: string;
  code?: string;
  patientId?: string;
};

/** PA03: última versión guardada de cada atención abierta en esta pestaña. */
const draftVersions = new Map<string, number>();

/** La ficha se bloqueo (falta el PIN): el candado de la pantalla escucha este evento. */
export const CLINICAL_LOCKED_EVENT = "zensya:clinical-locked";

/** El servidor pide el PIN: aparece encima de la pantalla, sin botar lo escrito. */
export function announceLock(status: number | undefined, code?: string) {
  if (status === 423) window.dispatchEvent(new CustomEvent(CLINICAL_LOCKED_EVENT, { detail: { code } }));
}

export class ClinicalLockedClientError extends Error {
  constructor(message: string, public code: string) {
    super(message);
  }
}

/** Otra persona escribió en esta atención mientras estaba abierta aquí. */
export class EditedElsewhereClientError extends Error {}

/** No atiende a esta persona: la pantalla ofrece los motivos para abrir la ficha. */
export class NotInCareClientError extends Error {
  constructor(message: string, public patientId: string) {
    super(message);
  }
}

async function request<T>(url: string, init: RequestInit | undefined, fallback: string): Promise<T> {
  const res = await fetch(url, init).catch(() => {
    throw new Error(`${fallback} Revisa tu conexión.`);
  });
  const data = (await res.json().catch(() => null)) as ApiResponse<T> | null;

  if (res.status === 423) {
    const code = data?.code ?? "PIN_REQUIRED";
    announceLock(res.status, code);
    throw new ClinicalLockedClientError(data?.error ?? "La ficha está bloqueada.", code);
  }

  // Se cerró la sesión: la pantalla para volver a entrar aparece encima y después se reintenta, igual que con el PIN.
  if (res.status === 401) throw new ClinicalLockedClientError(data?.error ?? "Tu sesión se cerró.", "SESSION");

  if (data?.code === NOT_IN_CARE && data.patientId) throw new NotInCareClientError(data.error ?? fallback, data.patientId);

  if (data?.code === "CLINICAL_EDIT_CONFLICT") throw new EditedElsewhereClientError(data.error ?? fallback);

  if (!res.ok || !data?.ok || data.item === undefined) {
    throw new Error(data?.error ?? fallback);
  }

  return data.item;
}

export class ConsultationsRepositoryHttp implements ConsultationsRepository {
  async getConsultation(appointmentId: string): Promise<ConsultationBootstrap> {
    const item = await request<ConsultationBootstrap>(
      `/api/consultations/${appointmentId}`,
      { cache: "no-store" },
      "No se pudo cargar la consulta."
    );
    // Se parte de la versión que se está viendo: si otra persona escribe después, se avisa desde el primer guardado.
    if (item.visit) draftVersions.set(appointmentId, item.version);
    else draftVersions.delete(appointmentId);
    return item;
  }

  async changeType(appointmentId: string, attentionTypeKey: string): Promise<{ moved: string[] }> {
    const item = await request<{ moved: string[]; version: number }>(
      `/api/consultations/${appointmentId}/type`,
      { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ attentionTypeKey }) },
      "No se pudo cambiar el tipo de atención."
    );
    draftVersions.set(appointmentId, item.version);
    return item;
  }

  async leave(appointmentId: string): Promise<void> {
    await request(`/api/consultations/${appointmentId}/leave`, { method: "POST" }, "No se pudo salir de la atención.");
    draftVersions.delete(appointmentId);
  }

  async noShow(appointmentId: string): Promise<void> {
    await request(`/api/consultations/${appointmentId}/no-show`, { method: "POST" }, "No se pudo marcar que no vino.");
    draftVersions.delete(appointmentId);
  }

  async freeSlots(appointmentId: string, query: { from: string; minutes: number }): Promise<{ days: FreeDay[]; suggested: FreeSlot | null }> {
    return request(`/api/consultations/${appointmentId}/free-slots?${new URLSearchParams({ from: query.from, minutes: String(query.minutes) })}`, { cache: "no-store" }, "No se pudieron buscar horas libres.");
  }

  async planSessions(appointmentId: string, query: { from: string; minutes: number; total: number; every: number }): Promise<FreeSlot[]> {
    const params = new URLSearchParams({ from: query.from, minutes: String(query.minutes), total: String(query.total), every: String(query.every) });
    const { sessions } = await request<{ sessions: FreeSlot[] }>(`/api/consultations/${appointmentId}/free-slots?${params}`, { cache: "no-store" }, "No se pudieron buscar horas libres.");
    return sessions.map(({ startAt, boxId }) => ({ startAt, boxId }));
  }

  async usedDiagnoses(): Promise<Array<{ text: string; code: string }>> {
    return request("/api/consultations/diagnoses", { cache: "no-store" }, "No se pudieron cargar los diagnósticos.");
  }

  async startConsultation(appointmentId: string, input: ConsultationStartInput): Promise<ConsultationVisit> {
    // Otra atención sobre la misma cita empieza su propia cuenta de versiones.
    draftVersions.delete(appointmentId);
    return request<ConsultationVisit>(
      `/api/consultations/${appointmentId}/start`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) },
      "No se pudo iniciar la consulta."
    );
  }

  async saveBackground(appointmentId: string, data: Omit<PatientBackgroundData, "updatedAt">): Promise<{ updatedAt: string }> {
    return request<{ updatedAt: string }>(
      `/api/consultations/${appointmentId}/background`,
      { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) },
      "No se pudieron guardar los antecedentes."
    );
  }

  async saveDraft(appointmentId: string, draft: ConsultationDraft): Promise<{ savedAt: string }> {
    // PA03: manda la versión que conoce esta pantalla; si otra persona editó después, el servidor responde 409.
    const baseVersion = draftVersions.get(appointmentId);
    const item = await request<{ savedAt: string; version?: number }>(
      `/api/consultations/${appointmentId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(baseVersion === undefined ? draft : { ...draft, baseVersion }),
      },
      "No se pudo guardar el avance."
    );
    if (typeof item.version === "number") draftVersions.set(appointmentId, item.version);
    return item;
  }

  async closeConsultation(
    appointmentId: string,
    input: ConsultationClosureInput
  ): Promise<ConsultationClosureResult> {
    const baseVersion = draftVersions.get(appointmentId);
    const result = await request<ConsultationClosureResult>(
      `/api/consultations/${appointmentId}/close`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(baseVersion === undefined ? input : { ...input, draft: { ...input.draft, baseVersion } }),
      },
      "No se pudo cerrar la consulta."
    );
    draftVersions.delete(appointmentId);
    return result;
  }
}
