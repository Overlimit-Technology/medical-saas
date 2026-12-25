import { formatChile } from "@/lib/chileTime";

/** Una hora libre de verdad: el profesional, el paciente y ese box están desocupados. */
export type FreeSlot = { startAt: string; boxId: string };
/** Un día con horas libres, para elegir otra. */
export type FreeDay = { date: string; slots: Array<FreeSlot & { time: string }> };

/**
 * Lo que se acuerda para después de la atención. Se guarda mientras se atiende (cifrado) y se agenda al firmar, junto
 * con todo lo demás.
 */
export type Closure = {
  next: "none" | "single" | "plan";
  /** Atajo elegido, en días desde hoy (7, 14, 28…). null: la fecha se eligió a mano. */
  after: number | null;
  slot: FreeSlot | null;
  minutes: number;
  notes: string;
  /** Varias sesiones. */
  total: number;
  every: number;
  objective: string;
  techniques: string[];
  sessions: FreeSlot[];
  /** Derivación. */
  referTo: string;
  referReason: string;
  referPriority: "normal" | "preferente" | "urgente";
  referSessions: number;
  referTechniques: string[];
};

export const emptyClosure = (minutes: number): Closure => ({
  next: "none",
  after: null,
  slot: null,
  minutes,
  notes: "",
  total: 10,
  every: 3,
  objective: "",
  techniques: [],
  sessions: [],
  referTo: "",
  referReason: "",
  referPriority: "normal",
  referSessions: 0,
  referTechniques: [],
});

/** Lo guardado a medio elegir, completo. Una hora que ya pasó no sirve: se vuelve a buscar. */
export function readClosure(saved: Partial<Closure> | null | undefined, minutes: number, now = Date.now()): Closure {
  const c = { ...emptyClosure(Math.min(480, Math.max(5, Math.round(minutes)))), ...(saved ?? {}) };
  const ahead = (slot: FreeSlot) => new Date(slot.startAt).getTime() > now;
  return { ...c, slot: c.slot && ahead(c.slot) ? c.slot : null, sessions: c.sessions.every(ahead) ? c.sessions : [] };
}

/** Cada cuánto se repite una sesión. La clave son los días que viajan al plan. */
export const FREQUENCIES: Array<{ every: number; label: string }> = [
  { every: 1, label: "Todos los días" },
  { every: 2, label: "3 veces por semana" },
  { every: 3, label: "2 veces por semana" },
  { every: 7, label: "1 vez por semana" },
  { every: 14, label: "Cada 2 semanas" },
  { every: 28, label: "Una vez al mes" },
];

export const frequencyText = (every: number) => (FREQUENCIES.find((f) => f.every === every)?.label ?? `Cada ${every} días`).toLowerCase();

/** Días de la semana para repetir N veces, con el descanso más parejo posible entre una sesión y otra. */
export function weekdaysFor(times: number, first: number, open: number[]): number[] {
  const others = open.filter((d) => d !== first);
  const size = Math.min(times, others.length + 1);
  const rests = (days: number[]) => {
    const s = [...days].sort((a, b) => a - b);
    return s.map((d, i) => (i + 1 < s.length ? s[i + 1] - d : s[0] + 7 - d)).sort((a, b) => a - b);
  };
  const better = (a: number[], b: number[]) => {
    const i = a.findIndex((v, k) => v !== b[k]);
    return i >= 0 && a[i] > b[i];
  };
  let best: number[] | null = null;
  const walk = (from: number, chosen: number[]) => {
    if (chosen.length === size) {
      if (!best || better(rests(chosen), rests(best))) best = chosen;
      return;
    }
    for (let i = from; i < others.length; i += 1) walk(i + 1, [...chosen, others[i]]);
  };
  walk(0, [first]);
  return (best ?? [first]).sort((a, b) => a - b);
}

const when = (iso: string) => formatChile(new Date(iso), "full");

/** Quien recibe la derivación trabaja por sesiones: conviene decir cuántas y con qué técnicas. */
export const bySessions = (target: string) => /kine|psico|nutri|ocupacional|derma/i.test(target);

/** Lo acordado, escrito: es lo que queda en la atención y sale en el documento firmado. */
export function closureText(c: Closure): { carePlan: string; referral: string } {
  const plan: string[] = [];
  if (c.next === "single" && c.slot) plan.push(`Próximo control: ${when(c.slot.startAt)}.`);
  if (c.next === "plan" && c.sessions.length) {
    plan.push(`${c.sessions.length} sesiones, ${frequencyText(c.every)}, desde el ${when(c.sessions[0].startAt)}.`);
    if (c.objective.trim()) plan.push(`Objetivo: ${c.objective.trim()}`);
    if (c.techniques.length) plan.push(`Técnicas y equipos: ${c.techniques.join(", ")}.`);
  }
  if (c.next !== "none" && c.notes.trim()) plan.push(c.notes.trim());

  const referral: string[] = [];
  if (c.referTo) {
    referral.push(`Se deriva a ${c.referTo}${c.referPriority !== "normal" ? ` (${c.referPriority})` : ""}.`);
    if (c.referReason.trim()) referral.push(`Motivo: ${c.referReason.trim()}`);
    if (bySessions(c.referTo)) {
      if (c.referSessions > 0) referral.push(`Sesiones sugeridas: ${c.referSessions}.`);
      if (c.referTechniques.length) referral.push(`Técnicas y equipos: ${c.referTechniques.join(", ")}.`);
    }
  }
  return { carePlan: plan.join("\n"), referral: referral.join("\n") };
}
