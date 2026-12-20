/**
 * 1.1 · Vistas únicas de los formularios de captación.
 *
 * Una «vista única» es un visitante (identificador anónimo guardado en su navegador) que abrió el formulario
 * en un día de Chile. Se cuentan igual las vistas de la página `/f/{slug}` y las del formulario embebido
 * (`?embed=1`, botón e iframe del sitio). Un envío también cuenta como vista de ese visitante si todavía no
 * había una ese día (por ejemplo, si el navegador bloqueó el aviso de vista), así la conversión no pasa de 100 %.
 */

/** Día de Chile (YYYY-MM-DD) en que cae un instante. */
export function chileDay(at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** Identificador anónimo de visitante: lo genera el navegador (UUID o similar). Nada personal. */
export function cleanVisitorId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  return /^[A-Za-z0-9_-]{8,64}$/.test(v) ? v : null;
}

/** Conversión mostrada: envíos sobre vistas únicas, redondeada y nunca sobre 100 %. `null` sin vistas. */
export function conversionRate(submissions: number, uniqueViews: number): number | null {
  if (!uniqueViews || uniqueViews <= 0) return null;
  const rate = Math.round((Math.max(0, submissions) / uniqueViews) * 100);
  return Math.min(100, rate);
}

/** Lo que necesita el contador: registrar (formulario, visitante, día) una sola vez y subir el total. */
export type FormViewStore = {
  /** Devuelve `true` si es la primera vez de ese visitante en ese formulario ese día. */
  insertOnce(formId: string, visitorId: string, day: string): Promise<boolean>;
  incrementViews(formId: string): Promise<void>;
};

/** Registra una vista única. Devuelve `true` si sumó. */
export async function recordUniqueView(store: FormViewStore, formId: string, visitorId: string, at: Date = new Date()): Promise<boolean> {
  const fresh = await store.insertOnce(formId, visitorId, chileDay(at));
  if (fresh) await store.incrementViews(formId);
  return fresh;
}
