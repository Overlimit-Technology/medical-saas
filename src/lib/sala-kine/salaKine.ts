/**
 * F-104 · Reglas de la Sala de kinesiología (D-225 en docs/rediseno/decisiones.md). Lógica pura, sin React ni base,
 * para que la pantalla (`src/presentation/sala-kine/SalaKine.tsx`) y las pruebas usen exactamente lo mismo.
 */

export type SalaLane = "llegar" | "sala" | "listas";

type Appt = { doctorId: string; status: string; arrivedAt?: string | null; startAt: string; endAt: string };
type Doctor = { id: string; profession?: string | null };
type Plan = { sessions: { nextSessionAt: string | null }; appointments: { doctorId: string }[] };

/** Profesión de kinesiología (también «fisioterapeuta»), sin importar mayúsculas ni tildes del resto. */
export const isKine = (profession: string | null | undefined) => /kine|fisio/i.test(profession ?? "");

/**
 * Quiénes aparecen en la sala: los profesionales con profesión de kine. Si ninguno la tiene registrada, todo el
 * equipo (para que la sala no quede vacía en una clínica que aún no completa las profesiones), con un aviso.
 */
export function salaRoster<D extends Doctor>(doctors: D[]): { kines: D[]; fallback: boolean } {
  const kines = doctors.filter((d) => isKine(d.profession));
  return kines.length ? { kines, fallback: false } : { kines: doctors, fallback: true };
}

/** Carril de una cita: canceladas no aparecen; atendidas o no-show, terminadas; con llegada, en sala. */
export function laneOf(a: Pick<Appt, "status" | "arrivedAt">): SalaLane | null {
  if (a.status === "CANCELLED") return null;
  if (a.status === "COMPLETED" || a.status === "NO_SHOW") return "listas";
  return a.arrivedAt ? "sala" : "llegar";
}

/** Citas del día de la sala (solo kines, y del kine elegido si hay filtro), por hora y repartidas por carril. */
export function salaBoard<A extends Appt>(items: A[], kineIds: Set<string>, kineFilter: string) {
  const day = items.filter((a) => kineIds.has(a.doctorId) && (!kineFilter || a.doctorId === kineFilter)).sort((x, y) => x.startAt.localeCompare(y.startAt));
  const lanes: Record<SalaLane, A[]> = { llegar: [], sala: [], listas: [] };
  for (const a of day) {
    const lane = laneOf(a);
    if (lane) lanes[lane].push(a);
  }
  return { day, lanes };
}

/** Planes activos atendidos por kines de la sala (y por el kine elegido, si hay filtro). */
export function salaPlans<P extends Plan>(plans: P[], kineIds: Set<string>, kineFilter: string) {
  const active = plans.filter((p) => p.appointments.some((a) => kineIds.has(a.doctorId)) && (!kineFilter || p.appointments.some((a) => a.doctorId === kineFilter)));
  // Sin próxima sesión agendada: hay que llamar al paciente para darle hora.
  const toSchedule = active.filter((p) => !p.sessions.nextSessionAt).slice(0, 12);
  return { active, toSchedule };
}

export type SessionTiming = { kind: "in_session"; minsLeft: number } | { kind: "waiting"; mins: number } | { kind: "unclosed"; mins: number } | null;

/**
 * Qué mostrar en la tarjeta de una cita activa que ya llegó: en sesión (minutos que quedan), esperando (desde que
 * llegó, mientras no empieza su hora) o sin cerrar (la hora ya terminó y nadie la marcó como atendida).
 */
export function sessionTiming(a: Appt, now: Date): SessionTiming {
  const active = a.status === "SCHEDULED" || a.status === "CONFIRMED";
  if (!active || !a.arrivedAt) return null;
  const start = new Date(a.startAt).getTime();
  const end = new Date(a.endAt).getTime();
  const t = now.getTime();
  const mins = (ms: number) => Math.max(0, Math.round(ms / 60000));
  if (t >= end) return { kind: "unclosed", mins: mins(t - end) };
  if (t >= start) return { kind: "in_session", minsLeft: mins(end - t) };
  return { kind: "waiting", mins: mins(t - new Date(a.arrivedAt).getTime()) };
}
