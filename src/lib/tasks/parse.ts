import { addDays } from "./dates";
import type { TaskTypeKey } from "./catalog";

/**
 * Lenguaje natural opcional para crear tareas escribiendo y Enter (sesión 7).
 * "Llamar a Juan Pérez mañana a las 10" → { title: "Llamar a Juan Pérez", date: <mañana>, time: "10:00", type: "CALL" }.
 * Es simple a propósito: si no entiende algo, lo deja en el título. No usa IA.
 */
export type ParsedTask = { title: string; date: string | null; time: string | null; type: TaskTypeKey };

const strip = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const WEEKDAYS = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const TYPE_WORDS: Array<[RegExp, TaskTypeKey]> = [
  [/^(llamar|llama|telefonear)\b/, "CALL"],
  [/^(cobrar|cobra)\b/, "CHARGE"],
  [/^(confirmar|confirma)\b/, "CONFIRM"],
  [/^(enviar|envia|escribir|escribe|responder|responde|mandar|manda|whatsapp|correo)\b/, "MESSAGE"],
  [/^(firmar|firma)\b/, "SIGNATURE"],
  [/^(aprobar|aprueba|revisar|revisa)\b/, "APPROVAL"],
  [/^(cerrar ficha|ficha)\b/, "RECORD"],
  [/^(seguimiento|controlar|recordar|agendar control)\b/, "FOLLOW_UP"],
];

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** today: "AAAA-MM-DD" en hora de Chile. */
export function parseTask(input: string, today: string): ParsedTask {
  let text = ` ${input.trim()} `;
  let date: string | null = null;
  let time: string | null = null;

  // Trabajamos sobre una versión sin tildes para encontrar, pero cortamos el texto original por posición.
  // Quita del texto la primera coincidencia que onMatch acepte (si lanza "skip", la deja en el título).
  const cut = (re: RegExp, onMatch: (m: RegExpExecArray) => void) => {
    const m = re.exec(strip(text));
    if (!m) return false;
    try {
      onMatch(m);
    } catch {
      return false;
    }
    text = text.slice(0, m.index) + " " + text.slice(m.index + m[0].length);
    return true;
  };

  // Hora: "a las 10", "a las 10:30", "10:30", "10am", "15 hrs", "10h"
  cut(/\s(?:a\s+las?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|hrs?|h)?(?=\s)/, (m) => {
    // Solo aceptar números sueltos si vienen con "a las" o con sufijo/minutos (si no, puede ser "20 pacientes").
    const raw = m[0];
    const explicit = /a\s+las?/.test(raw) || m[2] !== undefined || m[3] !== undefined;
    if (!explicit) throw new Error("skip");
    let h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    if (m[3] === "pm" && h < 12) h += 12;
    if (m[3] === "am" && h === 12) h = 0;
    if (h > 23 || min > 59) throw new Error("skip");
    time = `${pad(h)}:${pad(min)}`;
  });

  // Fechas relativas
  if (!cut(/\spasado\s+manana(?=\s)/, () => (date = addDays(today, 2)))) {
    cut(/\smanana(?=\s)/, () => (date = addDays(today, 1)));
  }
  cut(/\shoy(?=\s)/, () => (date = today));
  cut(/\sen\s+(\d{1,2}|un|una|dos|tres)\s+(dias?|semanas?)(?=\s)/, (m) => {
    const words: Record<string, number> = { un: 1, una: 1, dos: 2, tres: 3 };
    const n = Number(m[1]) || words[m[1]] || 1;
    date = addDays(today, /semana/.test(m[2]) ? n * 7 : n);
  });
  cut(/\s(?:la\s+)?(?:proxima|siguiente)\s+semana(?=\s)/, () => {
    const wd = new Date(`${today}T12:00:00Z`).getUTCDay();
    date = addDays(today, ((8 - wd) % 7) || 7);
  });
  cut(new RegExp(`\\s(?:el\\s+|este\\s+|proximo\\s+)?(${WEEKDAYS.join("|")})(?=\\s)`), (m) => {
    const target = WEEKDAYS.indexOf(m[1]);
    const wd = new Date(`${today}T12:00:00Z`).getUTCDay();
    date = addDays(today, (target - wd + 7) % 7);
  });
  // "15/11", "15-11", "15/11/2026"
  cut(/\s(?:el\s+)?(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?(?=\s)/, (m) => {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    let y = m[3] ? Number(m[3]) : Number(today.slice(0, 4));
    if (y < 100) y += 2000;
    if (mo < 1 || mo > 12 || d < 1 || d > 31) throw new Error("skip");
    let candidate = `${y}-${pad(mo)}-${pad(d)}`;
    if (!m[3] && candidate < today) candidate = `${y + 1}-${pad(mo)}-${pad(d)}`;
    date = candidate;
  });
  // "15 de noviembre"
  cut(new RegExp(`\\s(?:el\\s+)?(\\d{1,2})\\s+de\\s+(${MONTHS.join("|")})(?=\\s)`), (m) => {
    const y = Number(today.slice(0, 4));
    let candidate = `${y}-${pad(MONTHS.indexOf(m[2]) + 1)}-${pad(Number(m[1]))}`;
    if (candidate < today) candidate = `${y + 1}-${candidate.slice(5)}`;
    date = candidate;
  });

  if (time && !date) date = today;

  const title = text.replace(/\s+/g, " ").replace(/\s+([,.])/g, "$1").trim().replace(/[,\s]+$/, "");
  const lower = strip(title);
  const type = TYPE_WORDS.find(([re]) => re.test(lower))?.[1] ?? "OTHER";
  return { title: title.charAt(0).toUpperCase() + title.slice(1), date, time, type };
}
