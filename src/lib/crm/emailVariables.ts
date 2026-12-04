/**
 * Variables de los mensajes (correo, campañas y flujos). En el texto se guardan como `{{clave}}`, pero
 * nadie las escribe ni las ve así: el editor las muestra como etiquetas («Nombre del paciente») y el
 * envío las cambia por los datos de cada persona. Si un dato no existe (por ejemplo, no tiene cita),
 * la variable queda vacía.
 *
 * Nunca hay variables con datos de salud (diagnósticos, tratamientos, fichas): solo datos de contacto,
 * de la cita y de la clínica.
 */

export type VarGroup = "persona" | "cita" | "clinica" | "fechas" | "evento" | "promocion";
export type VarDef = { key: string; label: string; group: VarGroup; sample: string; hint?: string; /** Para eventos y promociones: a cuál pertenece. */ owner?: string };

export const VAR_GROUP_LABEL: Record<VarGroup, string> = {
  persona: "Quien recibe",
  cita: "Su próxima cita",
  clinica: "La clínica",
  fechas: "Fechas",
  evento: "Eventos",
  promocion: "Promociones",
};

export const STATIC_VARS: VarDef[] = [
  { key: "nombre", label: "Nombre del paciente", group: "persona", sample: "María", hint: "Solo el primer nombre" },
  { key: "nombre_completo", label: "Nombre completo", group: "persona", sample: "María José Pérez" },
  { key: "apellido", label: "Apellido", group: "persona", sample: "Pérez" },
  { key: "correo", label: "Correo del paciente", group: "persona", sample: "maria.perez@correo.cl" },

  { key: "cita_fecha", label: "Fecha de su cita", group: "cita", sample: "jueves 12 de diciembre", hint: "Su próxima cita agendada; vacío si no tiene" },
  { key: "cita_fecha_corta", label: "Fecha corta de su cita", group: "cita", sample: "12/12" },
  { key: "cita_dia", label: "Día de su cita", group: "cita", sample: "jueves" },
  { key: "cita_hora", label: "Hora de su cita", group: "cita", sample: "10:30" },
  { key: "cita_profesional", label: "Profesional de su cita", group: "cita", sample: "Camila Rojas" },
  { key: "ultima_visita", label: "Fecha de su última visita", group: "cita", sample: "3 de octubre", hint: "Última cita atendida" },

  { key: "clinica", label: "Nombre de la clínica", group: "clinica", sample: "tu clínica" },
  { key: "clinica_direccion", label: "Dirección de la clínica", group: "clinica", sample: "Av. Providencia 1234" },
  { key: "clinica_ciudad", label: "Ciudad de la clínica", group: "clinica", sample: "Santiago" },
  { key: "clinica_telefono", label: "Teléfono de la clínica", group: "clinica", sample: "+56 9 1234 5678" },
  { key: "clinica_correo", label: "Correo de la clínica", group: "clinica", sample: "contacto@clinica.cl" },
  { key: "clinica_horario", label: "Horario de atención", group: "clinica", sample: "08:00 a 20:00" },

  { key: "hoy", label: "Fecha de hoy", group: "fechas", sample: "lunes 9 de diciembre" },
  { key: "mes", label: "Mes actual", group: "fechas", sample: "diciembre" },
  { key: "anio", label: "Año actual", group: "fechas", sample: "2026" },
];

/** Una variable en el texto. Las claves de eventos y promociones llevan el slug: `evento.{slug}.fecha`. */
export const VAR_TOKEN = /\{\{\s*([a-z0-9_.-]+)\s*\}\}/gi;
export const VAR_SPLIT = /(\{\{\s*[a-z0-9_.-]+\s*\}\})/i;
export const tokenOf = (key: string) => `{{${key}}}`;
export const keyOf = (token: string) => token.replace(/[{}\s]/g, "").toLowerCase();

/** Claves que usa un texto. */
export function keysIn(...texts: string[]): Set<string> {
  const out = new Set<string>();
  for (const t of texts) for (const m of Array.from(t.matchAll(VAR_TOKEN))) out.add(m[1].toLowerCase());
  return out;
}

// ─── Formatos (hora de Chile) ───────────────────────────────────────────────
const TZ = "America/Santiago";
export const fmtFecha = (d: Date) => new Intl.DateTimeFormat("es-CL", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(d).replace(",", "");
export const fmtFechaSinDia = (d: Date) => new Intl.DateTimeFormat("es-CL", { timeZone: TZ, day: "numeric", month: "long" }).format(d);
export const fmtFechaCorta = (d: Date) => new Intl.DateTimeFormat("es-CL", { timeZone: TZ, day: "2-digit", month: "2-digit" }).format(d).replace(/-/g, "/");
export const fmtDia = (d: Date) => new Intl.DateTimeFormat("es-CL", { timeZone: TZ, weekday: "long" }).format(d);
export const fmtHora = (d: Date) => new Intl.DateTimeFormat("es-CL", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
export const fmtMes = (d: Date) => new Intl.DateTimeFormat("es-CL", { timeZone: TZ, month: "long" }).format(d);
export const fmtAnio = (d: Date) => new Intl.DateTimeFormat("es-CL", { timeZone: TZ, year: "numeric" }).format(d);

/** Variables de fecha de hoy. */
export function dateVars(now = new Date()): Record<string, string> {
  return { hoy: fmtFecha(now), mes: fmtMes(now), anio: fmtAnio(now) };
}

// ─── Eventos y promociones creados en la sede ───────────────────────────────
export type EventInfo = { slug: string; title: string; startAt: string | Date; endAt: string | Date; location?: string | null };
export type PromoInfo = { slug: string; title: string; highlight?: string | null; validUntil?: string | Date | null };

export function eventValues(e: EventInfo): Record<string, string> {
  const s = new Date(e.startAt);
  const en = new Date(e.endAt);
  const k = `evento.${e.slug}`;
  return {
    [`${k}.titulo`]: e.title,
    [`${k}.fecha`]: fmtFecha(s),
    [`${k}.hora`]: `${fmtHora(s)} a ${fmtHora(en)}`,
    [`${k}.lugar`]: e.location?.trim() || "",
  };
}

export function promoValues(p: PromoInfo): Record<string, string> {
  const k = `promo.${p.slug}`;
  return {
    [`${k}.titulo`]: p.title,
    [`${k}.destacado`]: p.highlight?.trim() || "",
    [`${k}.vence`]: p.validUntil ? fmtFechaSinDia(new Date(p.validUntil)) : "",
  };
}

const EVENT_FIELDS: Array<[string, string]> = [
  ["titulo", "Nombre"],
  ["fecha", "Fecha"],
  ["hora", "Horario"],
  ["lugar", "Lugar"],
];
const PROMO_FIELDS: Array<[string, string]> = [
  ["titulo", "Nombre"],
  ["destacado", "Lo destacado (ej.: 20% de descuento)"],
  ["vence", "Vigencia (válida hasta)"],
];

export function eventVarDefs(e: EventInfo): VarDef[] {
  const v = eventValues(e);
  return EVENT_FIELDS.map(([f, label]) => ({ key: `evento.${e.slug}.${f}`, label: `${label} del evento «${e.title}»`, group: "evento" as const, owner: e.title, sample: v[`evento.${e.slug}.${f}`] || "—" }));
}

export function promoVarDefs(p: PromoInfo): VarDef[] {
  const v = promoValues(p);
  return PROMO_FIELDS.map(([f, label]) => ({ key: `promo.${p.slug}.${f}`, label: `${label.split(" (")[0]} de la promoción «${p.title}»`, group: "promocion" as const, owner: p.title, sample: v[`promo.${p.slug}.${f}`] || "—" }));
}

/** Nombre corto para la etiqueta del editor (sin el «del evento …» cuando se ve en el menú del evento). */
export function shortLabel(def: VarDef) {
  if (def.group !== "evento" && def.group !== "promocion") return def.label;
  const f = def.key.split(".").pop() ?? "";
  return (def.group === "evento" ? EVENT_FIELDS : PROMO_FIELDS).find(([k]) => k === f)?.[1] ?? def.label;
}

/** Valores de ejemplo para vistas previas (el nombre de la clínica, el real). */
export function sampleVars(clinicName?: string, extra: VarDef[] = []): Record<string, string> {
  const out = Object.fromEntries([...STATIC_VARS, ...extra].map((v) => [v.key, v.sample]));
  if (clinicName) out.clinica = clinicName;
  return out;
}

/** Nombre de una variable que no está en el catálogo (un evento ya pasado, por ejemplo). */
export function fallbackLabel(key: string): string {
  const fixed = STATIC_VARS.find((v) => v.key === key);
  if (fixed) return fixed.label;
  const [kind, , field] = key.split(".");
  if (kind === "evento") return `${EVENT_FIELDS.find(([k]) => k === field)?.[1] ?? "Dato"} de un evento`;
  if (kind === "promo") return `${(PROMO_FIELDS.find(([k]) => k === field)?.[1] ?? "Dato").split(" (")[0]} de una promoción`;
  return "Variable";
}
