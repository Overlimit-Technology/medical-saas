/**
 * Contactos del CRM: interesados y pacientes en un solo directorio de contactabilidad.
 * Tipos, ciclo de vida, filtros y listas predefinidas, compartidos por la API y la pantalla.
 * Nunca lleva datos clínicos (Ley 20.584): solo nombre, medios de contacto, consentimiento,
 * etiquetas, origen, etapa y fechas de citas (no su motivo ni su contenido).
 */
import type { EngagementTier } from "./engagement";

export type ContactKind = "lead" | "patient";

/** Ciclo de vida (Seedly "Lifecycle"), con reglas fijas para que nadie tenga que moverlo a mano. */
export type Lifecycle = "interesado" | "calificado" | "paciente" | "recurrente" | "inactivo";

export const LIFECYCLE_ORDER: Lifecycle[] = ["interesado", "calificado", "paciente", "recurrente", "inactivo"];

export const LIFECYCLE_LABEL: Record<Lifecycle, string> = {
  interesado: "Interesado",
  calificado: "Calificado",
  paciente: "Paciente",
  recurrente: "Recurrente",
  inactivo: "Inactivo",
};

export const LIFECYCLE_HINT: Record<Lifecycle, string> = {
  interesado: "Preguntó y está en la primera etapa de su embudo",
  calificado: "Avanzó en el embudo (contactado, en negociación, con propuesta o ganado)",
  paciente: "Tiene ficha de paciente en la sede",
  recurrente: "Paciente con 2 o más atenciones en los últimos 12 meses",
  inactivo: "Interesado perdido, o paciente sin atenciones hace más de un año",
};

/** Punto de color de cada etapa del ciclo (la paleta del tablero, sin gritar). */
export const LIFECYCLE_DOT: Record<Lifecycle, string> = {
  interesado: "#818cf8",
  calificado: "#3b82f6",
  paciente: "#14b8a6",
  recurrente: "#10b981",
  inactivo: "#94a3b8",
};

export type ContactDTO = {
  /** "lead:<id>" o "patient:<id>". Un interesado que ya es paciente se muestra una sola vez, como paciente. */
  key: string;
  kind: ContactKind;
  leadId: string | null;
  patientId: string | null;
  name: string;
  phone: string;
  email: string;
  tags: string[];
  consent: boolean | null;
  consentAt: string | null;
  channels: ChannelConsent;
  lifecycle: Lifecycle;
  score: number;
  tier: EngagementTier;
  lastTouchAt: string | null;
  createdAt: string;
  /** Origen del interesado (whatsapp, instagram, ...). */
  channel: string | null;
  stage: { name: string; color: string; pipeline: string | null } | null;
  /** Atenciones (citas completadas) en 24 meses, última y próxima cita: solo fechas. */
  visits: number;
  lastVisitAt: string | null;
  nextVisitAt: string | null;
  followUpDate: string | null;
  /** Posibles duplicados: claves de otros contactos con el mismo teléfono o correo. */
  dup: string[];
  /** Campos personalizados (D-181): { clave: valor }. */
  fields: Record<string, string>;
  /** Datos para segmentar pacientes (D-211). null en interesados. Nunca datos clínicos. */
  segment: PatientSegment | null;
};

export type SexCode = "F" | "M" | "O";

export const SEX_LABEL: Record<SexCode, string> = { F: "Femenino", M: "Masculino", O: "Otro" };

/** Lo administrativo del paciente que sirve para segmentar: edad, sexo, comuna, cumpleaños, asistencia y pagos. */
export type PatientSegment = {
  age: number | null;
  sex: SexCode | null;
  city: string | null;
  /** Mes de cumpleaños (1 a 12). No se entrega la fecha completa. */
  birthMonth: number | null;
  /** Citas marcadas como inasistencia en los últimos 12 meses. */
  noShows12m: number;
  /** Total pagado en la caja en los últimos 12 meses (pesos). */
  paid12m: number;
};

/** "Femenino", "female", "F"... → F/M/O. */
export function sexOf(gender: string | null | undefined): SexCode | null {
  const g = fold((gender ?? "").trim());
  if (!g) return null;
  if (g === "f" || g.startsWith("fem")) return "F";
  if (g === "m" || g.startsWith("masc") || g === "male") return "M";
  return "O";
}

/** Edad cumplida a la fecha (zona de Chile no importa: se usa el día calendario UTC de la fecha guardada). */
export function ageFrom(birthDate: Date | string | null | undefined, now: Date): number | null {
  if (!birthDate) return null;
  const b = typeof birthDate === "string" ? new Date(birthDate) : birthDate;
  if (Number.isNaN(b.getTime())) return null;
  let age = now.getUTCFullYear() - b.getUTCFullYear();
  const m = now.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < b.getUTCDate())) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

export type ConsentFilter = "" | "yes" | "no" | "unknown";

export type ContactFilters = {
  q?: string;
  kind?: ContactKind | "";
  lifecycle?: Lifecycle[];
  tiers?: EngagementTier[];
  tags?: string[];
  consent?: ConsentFilter;
  channel?: string;
  /** Sin contacto (mensaje, nota o cita) hace al menos N días. */
  idleDays?: number | null;
  /** Creados en los últimos N días. */
  createdWithinDays?: number | null;
  duplicates?: boolean;
  /** Solo los que tienen teléfono (para llamar en cola). */
  hasPhone?: boolean;
  // ---- Segmentación de pacientes (D-211). Si hay alguno, los interesados quedan fuera. ----
  ageMin?: number | null;
  ageMax?: number | null;
  sex?: SexCode | "";
  /** Comuna o ciudad registrada, tal como aparece en la lista. */
  city?: string;
  /** Mes de cumpleaños 1 a 12; 0 = el mes en curso (sirve para listas que se reusan cada mes). */
  birthdayMonth?: number | null;
  /** Al menos N atenciones en 24 meses. */
  minVisits?: number | null;
  /** Al menos N inasistencias en 12 meses. */
  minNoShows?: number | null;
  /** Pagó al menos este monto en 12 meses. */
  minPaid?: number | null;
  /** Con o sin próxima cita agendada. */
  upcoming?: "" | "yes" | "no";
};

/** ¿Hay algún filtro que solo aplica a pacientes? */
export function hasPatientFilters(f: ContactFilters) {
  return Boolean(
    f.ageMin != null || f.ageMax != null || f.sex || f.city || f.birthdayMonth != null || f.minVisits || f.minNoShows || f.minPaid || f.upcoming
  );
}

/** Mes (1 a 12) que pide el filtro de cumpleaños; 0 = el mes en curso en Chile. */
export function birthdayMonthFor(value: number, now: Date) {
  if (value !== 0) return value;
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Santiago", month: "numeric" }).format(now));
}

export const contactKey = (kind: ContactKind, id: string) => `${kind}:${id}`;

export function parseContactKey(key: string): { kind: ContactKind; id: string } | null {
  const i = key.indexOf(":");
  if (i < 1) return null;
  const kind = key.slice(0, i);
  const id = key.slice(i + 1);
  if ((kind !== "lead" && kind !== "patient") || !id) return null;
  return { kind, id };
}

/** Teléfono comparable: solo dígitos, los últimos 9 (móviles de Chile); null si es muy corto. */
export function normalizePhone(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 8) return null;
  return digits.slice(-9);
}

export const normalizeEmail = (email: string | null | undefined) => {
  const e = (email ?? "").trim().toLowerCase();
  return e.includes("@") ? e : null;
};

const DAY = 86_400_000;

/** Sin tildes ni mayúsculas, para buscar "jose" y encontrar "José". */
export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function matchesContact(c: ContactDTO, f: ContactFilters, now: Date): boolean {
  if (f.q) {
    const q = fold(f.q.trim());
    const digits = f.q.replace(/\D/g, "");
    const hit = fold(c.name).includes(q) || c.email.toLowerCase().includes(q) || (digits.length >= 3 && c.phone.replace(/\D/g, "").includes(digits)) || c.tags.some((t) => fold(t).includes(q));
    if (!hit) return false;
  }
  if (f.kind && c.kind !== f.kind) return false;
  if (f.lifecycle?.length && !f.lifecycle.includes(c.lifecycle)) return false;
  if (f.tiers?.length && !f.tiers.includes(c.tier)) return false;
  if (f.tags?.length && !f.tags.every((t) => c.tags.includes(t))) return false;
  if (f.consent === "yes" && c.consent !== true) return false;
  if (f.consent === "no" && c.consent !== false) return false;
  if (f.consent === "unknown" && c.consent !== null) return false;
  if (f.channel && c.channel !== f.channel) return false;
  if (f.idleDays) {
    const since = c.lastTouchAt ?? c.createdAt;
    if (now.getTime() - new Date(since).getTime() < f.idleDays * DAY) return false;
  }
  if (f.createdWithinDays && now.getTime() - new Date(c.createdAt).getTime() > f.createdWithinDays * DAY) return false;
  if (f.duplicates && c.dup.length === 0) return false;
  if (f.hasPhone && !normalizePhone(c.phone)) return false;
  if (hasPatientFilters(f)) {
    const g = c.segment;
    if (c.kind !== "patient" || !g) return false;
    if (f.ageMin != null && (g.age === null || g.age < f.ageMin)) return false;
    if (f.ageMax != null && (g.age === null || g.age > f.ageMax)) return false;
    if (f.sex && g.sex !== f.sex) return false;
    if (f.city && fold(g.city ?? "") !== fold(f.city)) return false;
    if (f.birthdayMonth != null && g.birthMonth !== birthdayMonthFor(f.birthdayMonth, now)) return false;
    if (f.minVisits && c.visits < f.minVisits) return false;
    if (f.minNoShows && g.noShows12m < f.minNoShows) return false;
    if (f.minPaid && g.paid12m < f.minPaid) return false;
    if (f.upcoming === "yes" && !c.nextVisitAt) return false;
    if (f.upcoming === "no" && c.nextVisitAt) return false;
  }
  return true;
}

/** Cuántos filtros hay puestos (sin contar la búsqueda). */
export function activeFilterCount(f: ContactFilters) {
  return [
    f.kind, f.lifecycle?.length, f.tiers?.length, f.tags?.length, f.consent, f.channel, f.idleDays, f.createdWithinDays, f.duplicates, f.hasPhone,
    f.ageMin != null || f.ageMax != null, f.sex, f.city, f.birthdayMonth != null, f.minVisits, f.minNoShows, f.minPaid, f.upcoming,
  ].filter(Boolean).length;
}

/** Listas que trae el CRM (Seedly "Smart lists"); las de la sede se guardan en CrmSmartList. */
export const BUILTIN_LISTS: Array<{ id: string; name: string; hint: string; filters: ContactFilters }> = [
  { id: "todos", name: "Todos", hint: "Todos los contactos", filters: {} },
  { id: "nuevos", name: "Nuevos de la semana", hint: "Llegaron en los últimos 7 días", filters: { createdWithinDays: 7 } },
  { id: "calientes", name: "Con interés alto", hint: "Interacción tibia o caliente", filters: { tiers: ["caliente", "tibia"] } },
  { id: "sin-contacto", name: "Sin contacto hace 30 días", hint: "Ni mensajes, ni notas, ni citas en 30 días", filters: { idleDays: 30, lifecycle: ["interesado", "calificado", "paciente", "recurrente"] } },
  { id: "inactivos", name: "Pacientes inactivos", hint: "Sin atenciones hace más de un año", filters: { kind: "patient", lifecycle: ["inactivo"] } },
  { id: "consentimiento", name: "Aceptan comunicaciones", hint: "Con consentimiento registrado", filters: { consent: "yes" } },
  { id: "cumpleanos", name: "Cumpleaños este mes", hint: "Pacientes que están de cumpleaños este mes", filters: { kind: "patient", birthdayMonth: 0 } },
  { id: "inasistentes", name: "Faltaron a una cita", hint: "Pacientes con al menos una inasistencia en 12 meses", filters: { kind: "patient", minNoShows: 1 } },
  { id: "sin-proxima", name: "Recurrentes sin próxima cita", hint: "Pacientes frecuentes que no tienen hora agendada", filters: { kind: "patient", lifecycle: ["recurrente"], upcoming: "no" } },
  { id: "duplicados", name: "Posibles duplicados", hint: "Mismo teléfono o correo que otro contacto", filters: { duplicates: true } },
];

/** Resultado de una llamada en cola. */
export type CallOutcome = "no_contesta" | "volver_a_llamar" | "interesado" | "agendo" | "no_interesa" | "numero_equivocado";

export const CALL_OUTCOMES: Array<{ key: CallOutcome; label: string; hint: string }> = [
  { key: "no_contesta", label: "No contesta", hint: "Queda anotado; vuelve a la cola mañana" },
  { key: "volver_a_llamar", label: "Volver a llamar", hint: "Crea una tarea de llamada en Seguimiento" },
  { key: "interesado", label: "Le interesa", hint: "Avanza a la etapa siguiente de su embudo" },
  { key: "agendo", label: "Agendó", hint: "Queda anotado que tomó hora" },
  { key: "no_interesa", label: "No le interesa", hint: "Pasa a Perdido en su embudo" },
  { key: "numero_equivocado", label: "Número equivocado", hint: "Queda anotado para corregir el contacto" },
];

export const CALL_OUTCOME_LABEL = Object.fromEntries(CALL_OUTCOMES.map((o) => [o.key, o.label])) as Record<CallOutcome, string>;


/** Canales en los que un interesado puede aceptar o no comunicaciones (consentimiento por canal). */
export const CONSENT_CHANNELS = [
  { key: "email", label: "Correo" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "sms", label: "SMS" },
  { key: "llamada", label: "Llamadas" },
] as const;
export type ConsentChannel = (typeof CONSENT_CHANNELS)[number]["key"];
export type ChannelConsent = Partial<Record<ConsentChannel, boolean>>;

/** Lee el JSON guardado y deja solo canales conocidos con valor booleano. */
export function parseChannelConsent(value: unknown): ChannelConsent {
  const out: ChannelConsent = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const ch of CONSENT_CHANNELS) {
    const v = (value as Record<string, unknown>)[ch.key];
    if (typeof v === "boolean") out[ch.key] = v;
  }
  return out;
}
