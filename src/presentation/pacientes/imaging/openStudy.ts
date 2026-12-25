import { announceLock } from "@/data/consultations/ConsultationsRepository";
import type { ViewerStudy } from "./dicom/DicomViewer";

/** Trae un estudio listo para el visor, o falla con un mensaje para mostrar. */
export async function fetchStudy(studyId: string): Promise<ViewerStudy> {
  const res = await fetch(`/api/imaging/dicom/studies/${studyId}`, { cache: "no-store" }).catch(() => null);
  if (!res) throw new Error("Se cortó la conexión. Revisa tu internet y prueba de nuevo.");
  const body = await res.json().catch(() => null);
  announceLock(res.status, body?.code);
  if (!res.ok || !body?.ok) throw new Error(body?.error ?? "No se pudo abrir el estudio.");
  const study = body.study as ViewerStudy;
  if (!study.series.length) throw new Error("Este estudio todavía no tiene imágenes. Vuelve a subirlo.");
  return study;
}

/** «El paciente lo ve en su portal». Devuelve cómo quedó. */
export async function shareImage(patientId: string, imagingId: string, shared: boolean): Promise<boolean> {
  const res = await fetch(`/api/patients/${patientId}/imaging/${imagingId}/share`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shared }) }).catch(() => null);
  const body = await res?.json().catch(() => null);
  if (!res?.ok || !body?.ok) throw new Error(body?.error ?? "No se pudo cambiar. Revisa tu internet y prueba de nuevo.");
  return Boolean(body.shared);
}

/** Quita una imagen de la ficha (`reason`) o la devuelve (`null`). */
export async function removeImage(patientId: string, imagingId: string, reason: string | null): Promise<void> {
  const res = await fetch(`/api/patients/${patientId}/imaging/${imagingId}`, reason === null ? { method: "PATCH" } : { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }) }).catch(() => null);
  const body = await res?.json().catch(() => null);
  if (!res?.ok || !body?.ok) throw new Error(body?.error ?? "No se pudo completar. Revisa tu internet y prueba de nuevo.");
}
