import type { SalaFichaView } from "@/server/sala/SalaFicha";

export type SalaPerson = { appointmentId: string; name: string; startAt: string; doctorId: string; doctor: string; lane: "llegar" | "sala" | "listas" | null; noShow: boolean; started: boolean };
export type SalaData = { people: SalaPerson[]; kines: Array<{ id: string; name: string }>; authorizers: Array<{ id: string; name: string }>; active: { appointmentId: string; professionalId: string } | null };
export type Ficha = SalaFichaView;
export type Replacement = { id: string; status: string; requestedById: string; assignedDoctorId: string; patient: string; startAt: string | null; requestedBy: string; assigned: string; decidedBy: string | null; canDecide: boolean };

/** Abre el panel de la sala (y, si viene, a una persona). */
export const SALA_OPEN = "zensya:sala-abrir";
/** Cambió algo en la sala: las pantallas de la izquierda se actualizan. */
export const SALA_CHANGED = "zensya:sala-cambio";
export const openSala = (appointmentId?: string) => window.dispatchEvent(new CustomEvent(SALA_OPEN, { detail: { appointmentId } }));

export type Result<T> = { ok: true; item: T } | { ok: false; status: number; code?: string; error: string };

export async function sala<T>(path: string, method = "GET", body?: unknown, keepalive = false): Promise<Result<T>> {
  try {
    const res = await fetch(`/api/sala${path}`, { method, cache: "no-store", keepalive, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; item?: T; error?: string; code?: string } | null;
    if (res.ok && data?.ok) return { ok: true, item: data.item as T };
    return { ok: false, status: res.status, code: data?.code, error: data?.error ?? "No se pudo completar. Intenta de nuevo." };
  } catch {
    return { ok: false, status: 0, error: "Sin conexión. Intenta de nuevo." };
  }
}

export const hourOf = (iso: string) => new Date(iso).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Santiago" });
export const dayOf = (iso: string) => new Date(iso).toLocaleDateString("es-CL", { day: "numeric", month: "short", timeZone: "America/Santiago" });
