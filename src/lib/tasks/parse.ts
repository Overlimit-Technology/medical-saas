import { addDays } from "./dates";
import type { TaskTypeKey } from "./catalog";

/**
 * Escritura rápida de tareas, sin IA: "Llamar a Juan Pérez mañana a las 10" →
 * { title: "Llamar a Juan Pérez", date: <mañana>, time: "10:00", type: "CALL" }.
 * Tolera errores de tipeo ("viernese", "mñana", "als 8") solo en palabras de fecha y hora, y solo si hay un
 * único candidato claro. Lo que no entiende queda en el título, tal como se escribió.
 */
export type ParsedTask = {
  title: string;
  date: string | null;
  time: string | null;
  type: TaskTypeKey;
  /** Lo que se leyó como día y como hora, tal como se escribió. */
  dateText: string | null;
  timeText: string | null;
};

export type ParseOptions = {
  /** Hora actual en Chile, "HH:MM": con ella no se proponen horas que ya pasaron. */
  now?: string;
  /** Horario de la clínica, "HH:MM": decide si "a las 8" es de la mañana o de la noche. */
  open?: string;
  close?: string;
  /** Lo que la persona pidió no tomar: vuelve al título. */
  keepDate?: boolean;
  keepTime?: boolean;
};

const strip = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Empieza con mayúscula. */
const capital = (s: string) => s.charAt(0) !== s.charAt(0).toLowerCase();
const pad = (n: number) => String(n).padStart(2, "0");
const minutes = (hhmm: string | undefined, fallback: number) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
};

const WEEKDAYS = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MONTH_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const NUMBERS: Record<string, number> = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, quince: 15 };

/** Palabras reales a una letra de un día: nunca se corrigen. */
const REAL_WORDS = new Set(
  "manzana manada banana mananas lunas lunar lunares partes artes mates martas sabana sabanas salado sacado sabados domingos dominio vienes jueces nueves huevos lentes funes".split(" "),
);
/** Después de estas palabras suele venir un nombre: "llamar a Domingo". */
const BEFORE_NAME = new Set(["a", "con", "don", "dona", "sr", "sra", "srta", "dr", "dra", "paciente", "doctor", "doctora", "senor", "senora"]);

/** Letras que cambian entre dos palabras (dos letras cruzadas cuentan como un error). */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** Índice de la palabra en la lista, igual o con un error de tipeo; -1 si no calza o si calza con más de una. */
function closest(word: string, list: string[], original = word): number {
  const exact = list.indexOf(word);
  if (exact >= 0) return exact;
  // Con mayúscula puede ser un nombre o apellido.
  if (word.length < 4 || REAL_WORDS.has(word) || (capital(original) && original !== original.toUpperCase())) return -1;
  const hits = list.map((w, i) => ({ i, d: distance(word, w), max: w.length >= 9 ? 2 : 1 })).filter((h) => h.d <= h.max);
  return hits.length === 1 ? hits[0].i : -1;
}

const TYPE_WORDS: Array<[string[], TaskTypeKey]> = [
  [["llamar", "llama", "telefonear"], "CALL"],
  [["cobrar", "cobra"], "CHARGE"],
  [["confirmar", "confirma"], "CONFIRM"],
  [["enviar", "envia", "escribir", "escribe", "responder", "responde", "mandar", "manda", "whatsapp", "correo"], "MESSAGE"],
  [["firmar", "firma"], "SIGNATURE"],
  [["aprobar", "aprueba", "revisar", "revisa"], "APPROVAL"],
  [["cerrar ficha", "ficha"], "RECORD"],
  [["seguimiento", "controlar", "recordar", "agendar control"], "FOLLOW_UP"],
];

function typeOf(title: string): TaskTypeKey {
  const lower = strip(title);
  const exact = TYPE_WORDS.find(([words]) => words.some((w) => lower === w || (lower.startsWith(w) && !/[a-z0-9]/.test(lower[w.length]))));
  if (exact) return exact[1];
  // Verbo con un error ("lamar a Juan").
  const first = /^[a-z]+/.exec(lower)?.[0] ?? "";
  if (first.length < 5) return "OTHER";
  const near = TYPE_WORDS.filter(([words]) => words.some((w) => w.length >= 6 && w.endsWith("r") && !w.includes(" ") && distance(first, w) === 1));
  return near.length === 1 ? near[0][1] : "OTHER";
}

/** today: "AAAA-MM-DD" en hora de Chile. */
export function parseTask(input: string, today: string, options: ParseOptions = {}): ParsedTask {
  let text = ` ${input.normalize("NFC").trim()} `;
  let date: string | null = null;
  let time: string | null = null;
  let dateText: string | null = null;
  let timeText: string | null = null;
  let weekday = false;
  /** Hora de 1 a 11 sin "am", "pm" ni "de la tarde". */
  let ambiguous = false;

  // Se busca sobre una versión sin tildes (mismo largo) y se corta el texto original por posición.
  // Prueba cada coincidencia hasta que `accept` devuelva true; lo aceptado sale del título.
  const cut = (source: string, accept: (m: RegExpExecArray, original: string) => boolean): string | null => {
    const plain = strip(text);
    if (plain.length !== text.length) return null;
    const re = new RegExp(source, "g");
    for (let m = re.exec(plain); m; m = re.exec(plain)) {
      const original = text.slice(m.index, m.index + m[0].length);
      if (accept(m, original)) {
        text = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`;
        return original.trim();
      }
      re.lastIndex = m.index + 1;
    }
    return null;
  };
  const END = "(?=[\\s,.;!?)])";
  const lastWord = (s: string) => s.trim().split(/\s+/).pop() ?? "";
  const wordBefore = (m: RegExpExecArray) => lastWord(m.input.slice(0, m.index));
  /** "a las 8 pacientes", "el 20 cajas": el número cuenta cosas, no es una hora ni un día. */
  const countsThings = (m: RegExpExecArray) => {
    const next = /^\s+([a-z]+)/.exec(m.input.slice(m.index + m[0].length))?.[1];
    if (!next || next.length < 4 || !next.endsWith("s") || closest(next, WEEKDAYS) >= 0) return false;
    const at = m.input.indexOf(next, m.index + m[0].length);
    return !capital(text.slice(at));
  };

  if (!options.keepTime) {
    const setTime = (h: number, min: number, part: string | undefined, exact: boolean) => {
      if (h > 23 || min > 59) return false;
      if (part && /pm|tarde|noche/.test(part) && h < 12) h += 12;
      else if (part && /am|manana|madrugada/.test(part) && h === 12) h = 0;
      else if (!part && !exact && h >= 1 && h <= 11) ambiguous = true;
      time = `${pad(h)}:${pad(min)}`;
      return true;
    };
    const PART = "\\s*(am|pm|a\\.m\\.?|p\\.m\\.?|de la manana|de la tarde|de la noche|de la madrugada)?";
    const A_LAS = "\\s(?:a\\s*(?:las?|ls|lsa|als|los)|als)";
    const words = Object.keys(NUMBERS).filter((w) => NUMBERS[w] <= 12 && w !== "un" && w !== "uno").join("|");
    // "a las 10", "als 8", "a las 10:30", "a las ocho y media de la tarde". Pegado solo vale un número ("alas8"): la palabra pide
    // un espacio antes. Sin `(?<=…)`: Safari anterior a 16.4 no lo entiende y se cae la pantalla.
    timeText = cut(`${A_LAS}(?:\\s+|(?=\\d))(\\d{1,2}|(?:${words}))(?:[:.](\\d{2})|\\s+(y media|y cuarto|menos cuarto))?(?:\\s*(?:hrs?|horas?|h))?${PART}${END}`, (m) => {
      const n = NUMBERS[m[1]] ?? Number(m[1]);
      if (!m[2] && !m[3] && !m[4] && countsThings(m)) return false;
      const extra = m[3] === "y media" ? 30 : m[3] === "y cuarto" ? 15 : m[3] === "menos cuarto" ? -15 : Number(m[2] ?? 0);
      const total = n * 60 + extra;
      return setTime(Math.floor(total / 60), total % 60, m[4]?.replace(/\./g, ""), /^0\d$/.test(m[1]));
    });
    // "10:30", "18:30 hrs"
    if (!time) timeText = cut(`\\s(\\d{1,2}):(\\d{2})(?:\\s*(?:hrs?|horas?|h))?${PART}${END}`, (m) => setTime(Number(m[1]), Number(m[2]), m[3]?.replace(/\./g, ""), /^0\d$/.test(m[1])));
    // "10am", "15 hrs", "10h"
    if (!time) timeText = cut(`\\s(\\d{1,2})\\s*(am|pm|hrs|hr|h)${END}`, (m) => setTime(Number(m[1]), 0, /am|pm/.test(m[2]) ? m[2] : undefined, /^0\d$/.test(m[1])));
    if (!time) timeText = cut(`\\s(?:al|a)\\s+medio\\s?dia${END}`, () => setTime(12, 0, undefined, true));
  }

  if (!options.keepDate) {
    const relative = (n: number) => {
      date = addDays(today, n);
      return true;
    };
    const isTomorrow = (m: RegExpExecArray, original: string) => {
      const before = wordBefore(m);
      // "en la mañana" es una parte del día, no el día siguiente.
      return !["la", "esta", "cada", "toda"].includes(before) && !BEFORE_NAME.has(before) && closest(lastWord(m[0]), ["manana"], lastWord(original)) === 0;
    };
    const calendarDate = (y: number | null, mo: number, d: number) => {
      const year = y ?? Number(today.slice(0, 4));
      const real = (yy: number) => new Date(Date.UTC(yy, mo - 1, d)).getUTCDate() === d;
      if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
      let candidate = `${year}-${pad(mo)}-${pad(d)}`;
      let used = year;
      if (y === null && candidate < today) candidate = `${(used = year + 1)}-${pad(mo)}-${pad(d)}`;
      if (!real(used)) return false;
      date = candidate;
      return true;
    };
    const attempts: Array<() => string | null> = [
      () => cut(`\\s([a-z]{5,7})\\s+[a-z]{4,8}${END}`, (m, o) => closest(m[1], ["pasado"], o.trim()) === 0 && closest(lastWord(m[0]), ["manana"], lastWord(o)) === 0 && relative(2)),
      // "15/11", "15-11", "15/11/2026"
      () =>
        cut(`\\s(?:el\\s+)?(\\d{1,2})[/-](\\d{1,2})(?:[/-](\\d{4}|\\d{2}))?${END}`, (m) =>
          calendarDate(m[3] ? (Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3])) : null, Number(m[2]), Number(m[1])),
        ),
      // "15 de noviembre", "15 nov"
      () =>
        cut(`\\s(?:el\\s+)?(\\d{1,2})\\s+(de\\s+)?([a-z]{3,11})${END}`, (m, o) => {
          const short = MONTH_SHORT.indexOf(m[3] === "sept" ? "sep" : m[3]);
          const month = short >= 0 ? short : m[2] || MONTHS.includes(m[3]) ? closest(m[3], MONTHS, lastWord(o)) : -1;
          return month >= 0 && calendarDate(null, month + 1, Number(m[1]));
        }),
      () =>
        cut(`\\s(?:en|dentro de)\\s+(\\d{1,2}|${Object.keys(NUMBERS).join("|")})\\s+(dias?|semanas?)${END}`, (m) => {
          const n = NUMBERS[m[1]] ?? Number(m[1]);
          return relative(m[2].startsWith("semana") ? n * 7 : n);
        }),
      () => cut(`\\s(?:la\\s+)?(?:(?:proxima|siguiente|otra)\\s+semana|semana\\s+(?:que viene|proxima|siguiente))${END}`, () => relative((8 - new Date(`${today}T12:00:00Z`).getUTCDay()) % 7 || 7)),
      () =>
        cut(`\\s(?:(?:el|este|para el)\\s+)?(?:proximo\\s+)?([a-z]{4,11})(?:\\s+(?:proximo|que viene))?${END}`, (m, o) => {
          const at = strip(o).indexOf(m[1]);
          const i = closest(m[1], WEEKDAYS, o.slice(at, at + m[1].length));
          if (i < 0 || (m[0].trim() === m[1] && BEFORE_NAME.has(wordBefore(m)))) return false;
          weekday = true;
          return relative((i - new Date(`${today}T12:00:00Z`).getUTCDay() + 7) % 7);
        }),
      () => cut(`\\s(?:hoy|hoi|ohy|oy|hoyy)(?:\\s+(?:dia|mismo))?${END}`, () => relative(0)),
      () => cut(`\\s[a-z]{5,8}${END}`, (m, o) => isTomorrow(m, o) && relative(1)),
      // "el 15": este mes, o el próximo si ya pasó.
      () =>
        cut("\\sel\\s+(\\d{1,2})(?=[\\s,])", (m) => {
          if (countsThings(m)) return false;
          const d = Number(m[1]);
          const [y, mo] = today.split("-").map(Number);
          const next = d < Number(today.slice(8)) ? mo + 1 : mo;
          return next > 12 ? calendarDate(y + 1, 1, d) : calendarDate(y, next, d);
        }),
    ];
    for (const attempt of attempts) {
      dateText = attempt();
      if (date) break;
    }
  }

  if (time) {
    const chosen = date as string | null;
    const now = options.now ? minutes(options.now, 0) : null;
    const passed = (min: number) => now !== null && min <= now && (chosen === null || chosen === today);
    const typed = minutes(time, 0);
    let pick = typed;
    if (ambiguous) {
      const open = minutes(options.open, 8 * 60);
      const close = minutes(options.close, 20 * 60);
      const both = [typed, typed + 12 * 60];
      const inside = both.filter((c) => c >= open && c < close);
      pick = inside.length ? inside.find((c) => !passed(c)) ?? inside[0] : typed >= 7 * 60 ? both[0] : both[1];
    }
    time = `${pad(Math.floor(pick / 60))}:${pad(pick % 60)}`;
    // Sin día: hoy, o mañana si esa hora ya pasó. "El jueves" siendo jueves y con la hora pasada es el otro jueves.
    if (!chosen && !options.keepDate) date = passed(pick) ? addDays(today, 1) : today;
    else if (weekday && passed(pick)) date = addDays(today, 7);
  }

  const title = text.replace(/\s+/g, " ").replace(/\s+([,.;!?)])/g, "$1").trim().replace(/^[,.;\s]+|[,;\s]+$/g, "");
  return { title: title.charAt(0).toUpperCase() + title.slice(1), date, time, type: typeOf(title), dateText, timeText };
}
