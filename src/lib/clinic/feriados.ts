/**
 * Feriados de Chile calculados por ley, para cualquier año: así ninguna sede queda sin feriados porque nadie cargó
 * el año nuevo. Lo que esté en la tabla `Holiday` (elecciones, feriados que se decreten) se suma a esto.
 *
 * Reglas: Ley 19.668 (San Pedro y Encuentro de Dos Mundos se corren al lunes), Ley 20.299 (iglesias evangélicas al
 * viernes), Ley 20.215 y 20.983 (17 y 20 de septiembre, y 2 de enero), Ley 21.357 (pueblos indígenas, el día del
 * solsticio de invierno), y los regionales de Arica y Ñuble.
 */
export type ChileHoliday = { date: string; name: string; regionCode: string };

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const dow = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/** Domingo de Resurrección (algoritmo gregoriano anónimo). */
export function easterSunday(y: number): { m: number; d: number } {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const k = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * k + 114;
  return { m: Math.floor(n / 31), d: (n % 31) + 1 };
}

/** Día del solsticio de junio en hora de Chile (Meeus, con los términos periódicos principales). */
export function winterSolsticeDay(y: number): number {
  const Y = (y - 2000) / 1000;
  const jde0 = 2451716.56767 + 365241.62603 * Y + 0.00325 * Y ** 2 + 0.00888 * Y ** 3 - 0.0003 * Y ** 4;
  const T = (jde0 - 2451545) / 36525;
  const rad = Math.PI / 180;
  const W = (35999.373 * T - 2.47) * rad;
  const dl = 1 + 0.0334 * Math.cos(W) + 0.0007 * Math.cos(2 * W);
  const terms: Array<[number, number, number]> = [
    [485, 324.96, 1934.136], [203, 337.23, 32964.467], [199, 342.08, 20.186], [182, 27.85, 445267.112],
    [156, 73.14, 45036.886], [136, 171.52, 22518.443], [77, 222.54, 65928.934], [74, 296.72, 3034.906],
    [70, 243.58, 9037.513], [58, 119.81, 33718.147], [52, 297.17, 150.678], [50, 21.02, 2281.226],
    [45, 247.54, 29929.562], [44, 325.15, 31555.956], [29, 60.93, 4443.417], [18, 155.12, 67555.328],
    [17, 288.79, 4562.452], [16, 198.04, 62894.029], [14, 199.76, 31436.921], [12, 95.39, 14577.848],
    [12, 287.11, 31931.756], [12, 320.81, 34777.259], [9, 227.73, 1222.114], [8, 15.45, 16859.074],
  ];
  const s = terms.reduce((sum, [A, B, C]) => sum + A * Math.cos((B + C * T) * rad), 0);
  const jde = jde0 + (0.00001 * s) / dl;
  // Chile en junio va cuatro horas detrás de UTC; el minuto de diferencia entre hora terrestre y UTC no cambia el día.
  const local = new Date((jde - 2440587.5) * 86_400_000 - 4 * 3_600_000 - 69_000);
  return local.getUTCDate();
}

/** Ley 19.668: martes, miércoles o jueves pasan al lunes anterior; el viernes, al lunes siguiente. */
function toMonday(y: number, m: number, d: number): string {
  const w = dow(y, m, d);
  if (w >= 2 && w <= 4) return iso(y, m, d - (w - 1));
  if (w === 5) return iso(y, m, d + 3);
  return iso(y, m, d);
}

export function chileHolidays(y: number): ChileHoliday[] {
  const out: ChileHoliday[] = [];
  const add = (date: string, name: string, regionCode = "") => out.push({ date, name, regionCode });
  const easter = easterSunday(y);

  add(iso(y, 1, 1), "Año Nuevo");
  if (dow(y, 1, 1) === 0) add(iso(y, 1, 2), "Feriado de Año Nuevo");
  add(iso(y, easter.m, easter.d - 2), "Viernes Santo");
  add(iso(y, easter.m, easter.d - 1), "Sábado Santo");
  add(iso(y, 5, 1), "Día del Trabajo");
  add(iso(y, 5, 21), "Glorias Navales");
  add(iso(y, 6, 7), "Morro de Arica", "CL-AP");
  if (y >= 2021) add(iso(y, 6, winterSolsticeDay(y)), "Pueblos Indígenas");
  add(toMonday(y, 6, 29), "San Pedro y San Pablo");
  add(iso(y, 7, 16), "Virgen del Carmen");
  add(iso(y, 8, 15), "Asunción de la Virgen");
  add(iso(y, 8, 20), "Natalicio de O'Higgins", "CL-NB");
  const sept18 = dow(y, 9, 18);
  if (sept18 === 2 || sept18 === 6) add(iso(y, 9, 17), "Fiestas Patrias");
  add(iso(y, 9, 18), "Fiestas Patrias");
  add(iso(y, 9, 19), "Glorias del Ejército");
  if (sept18 === 3) add(iso(y, 9, 20), "Fiestas Patrias");
  add(toMonday(y, 10, 12), "Encuentro de Dos Mundos");
  const oct31 = dow(y, 10, 31);
  add(oct31 === 2 ? iso(y, 10, 27) : oct31 === 3 ? iso(y, 11, 2) : iso(y, 10, 31), "Iglesias Evangélicas y Protestantes");
  add(iso(y, 11, 1), "Todos los Santos");
  add(iso(y, 12, 8), "Inmaculada Concepción");
  add(iso(y, 12, 25), "Navidad");
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.regionCode.localeCompare(b.regionCode));
}

/** Los feriados de los años que toca el rango, más los de la tabla (que ganan si es el mismo día y región). */
export function holidaysBetween(from: string, to: string, stored: ChileHoliday[]): ChileHoliday[] {
  const map = new Map<string, ChileHoliday>();
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) for (const h of chileHolidays(y)) map.set(`${h.date}|${h.regionCode}`, h);
  for (const h of stored) if (!map.has(`${h.date}|${h.regionCode}`)) map.set(`${h.date}|${h.regionCode}`, h);
  return Array.from(map.values()).filter((h) => h.date >= from && h.date <= to).sort((a, b) => a.date.localeCompare(b.date) || a.regionCode.localeCompare(b.regionCode));
}
