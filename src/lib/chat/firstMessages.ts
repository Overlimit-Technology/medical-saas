/**
 * Textos propios para escribir primero por WhatsApp: pasadas 24 horas, solo acepta textos aprobados antes.
 * La persona escribe «Hola {nombre}»; WhatsApp recibe «Hola {{1}}» con un ejemplo. Qué dato es cada número viaja
 * en el nombre interno (`control__nombre_fecha`): así el chat pide «Nombre» y «Fecha», no «Variable 1».
 */
export const TEXT_DATA = [
  { key: "nombre", label: "Nombre", example: "Josefa" },
  { key: "fecha", label: "Fecha", example: "jueves 19 de noviembre" },
  { key: "hora", label: "Hora", example: "10:00" },
  { key: "profesional", label: "Profesional", example: "Valentina Soto" },
] as const;

export const FIRST_MESSAGE_MAX = 900;
const VARIABLE = /\{\{(\d+)\}\}/g;
const TOKEN = /\{([^{}]*)\}/g;

const slug = (v: string) =>
  v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60).replace(/_+$/, "");

/** Los que Zensya crea sola se manejan en Avisos automáticos. */
export const isZensyaText = (name: string) => name.startsWith("zensya_");

/** «control_anual__nombre_fecha» → «Control anual». */
export function firstMessageTitle(name: string): string {
  const words = name.replace(/^zensya_/, "").split("__")[0].replace(/_+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "Texto";
}

/** Qué dato es cada número. En un texto creado fuera de Zensya solo se deduce lo evidente: «Hola {{1}}», «el {{2}} a las {{3}}». */
function keysOf(name: string, body: string): Record<number, string | undefined> {
  const own = (name.split("__")[1] ?? "").split("_").filter(Boolean);
  if (own.length) return Object.fromEntries(own.map((key, i) => [i + 1, key]));
  const keys: Record<number, string> = {};
  const hello = body.match(/\bhola,?\s+\{\{(\d+)\}\}/i);
  if (hello) keys[Number(hello[1])] = "nombre";
  const when = body.match(/\bel\s+\{\{(\d+)\}\}\s+a\s+las\s+\{\{(\d+)\}\}/i);
  if (when) [keys[Number(when[1])], keys[Number(when[2])]] = ["fecha", "hora"];
  return keys;
}
const dataOf = (key: string | undefined) => TEXT_DATA.find((d) => d.key === key);

/** Lo que hay que completar al enviarlo, en orden. Si no se sabe qué es: «Dato 1». */
export function firstMessageData(name: string, body: string, count: number): string[] {
  const keys = keysOf(name, body);
  return Array.from({ length: count }, (_, i) => dataOf(keys[i + 1])?.label ?? `Dato ${i + 1}`);
}

/** El texto como lo recibe el paciente, con ejemplos. */
export function firstMessageExample(name: string, body: string): string {
  const keys = keysOf(name, body);
  return body.replace(VARIABLE, (_all, n: string) => dataOf(keys[Number(n)])?.example ?? "…");
}

export const usedData = (text: string): string[] => Array.from(text.matchAll(TOKEN)).map((m) => m[1].trim().toLowerCase());

export const withExamples = (text: string) => text.replace(TOKEN, (all, key: string) => TEXT_DATA.find((d) => d.key === key.trim().toLowerCase())?.example ?? all);

type Built = { ok: true; name: string; body: string; examples: string[] } | { ok: false; problem: string };

/** Lo que se le manda a WhatsApp, o qué falta corregir. `taken`: nombres que ya existen. */
export function buildFirstMessage(title: string, text: string, taken: string[] = []): Built {
  const no = (problem: string): Built => ({ ok: false, problem });
  const base = slug(title);
  if (base.length < 2) return no("Ponle un nombre corto, por ejemplo «Control anual».");
  if (taken.some((t) => slug(firstMessageTitle(t)) === base)) return no("Ya tienes un texto con ese nombre.");
  const clean = text.trim();
  if (!clean) return no("Escribe el mensaje.");
  if (clean.length > FIRST_MESSAGE_MAX) return no(`El mensaje es muy largo: máximo ${FIRST_MESSAGE_MAX} letras.`);
  const used = usedData(clean);
  const unknown = used.find((k) => !TEXT_DATA.some((d) => d.key === k));
  if (unknown !== undefined) return no(`No conocemos el dato {${unknown}}. Agrégalo con los botones.`);
  if (new Set(used).size !== used.length) return no("Cada dato va una sola vez en el mensaje.");
  if (/^\{[^{}]*\}/.test(clean)) return no("WhatsApp pide partir con una palabra. Prueba con «Hola» antes del dato.");
  let n = 0;
  const body = clean.replace(TOKEN, () => `{{${++n}}}`);
  return {
    ok: true,
    name: used.length ? `${base}__${used.join("_")}` : base,
    // Tampoco puede terminar en un dato: se cierra con un punto.
    body: /\}\}$/.test(body) ? `${body}.` : body,
    examples: used.map((k) => TEXT_DATA.find((d) => d.key === k)!.example),
  };
}
