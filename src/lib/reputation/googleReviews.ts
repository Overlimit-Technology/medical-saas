/**
 * XC07 · Reglas de la reputación en Google que no dependen de la red ni de la base: convertir las respuestas de la
 * Business Profile API y de Places API a un resumen único (nota, total, nuevas del mes y últimas 10 reseñas) y
 * formatear la nota para mostrarla.
 */

export const GOOGLE_SCOPE = "https://www.googleapis.com/auth/business.manage";

export type ReviewSource = "business_profile" | "places";

export type ReviewItem = {
  id: string;
  author: string;
  rating: number | null;
  text: string | null;
  createdAt: string;
  replied: boolean;
};

export type ReputationSummary = {
  source: ReviewSource;
  rating: number | null;
  total: number | null;
  newThisMonth: number | null;
  month: string;
  latest: ReviewItem[];
};

const STARS: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

/** «FIVE» → 5; números de 1 a 5 se aceptan tal cual; lo demás, null. */
export function starToNumber(v: unknown): number | null {
  if (typeof v === "number" && v >= 1 && v <= 5) return v;
  if (typeof v === "string" && STARS[v]) return STARS[v];
  return null;
}

/** Mes AAAA-MM de una fecha, en hora de Chile. */
export function chileMonth(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit" }).formatToParts(new Date(iso));
  return `${parts.find((p) => p.type === "year")?.value}-${parts.find((p) => p.type === "month")?.value}`;
}

const clip = (s: unknown, n: number) => (typeof s === "string" && s.trim() ? s.trim().slice(0, n) : null);
// Google agrega «(Translated by Google)» y el original; se muestra solo el texto original.
const originalText = (s: string | null) => (s ? (s.split(/\n\n\(Original\)\n/)[1] ?? s.split(/\n?\(Translated by Google\)/)[0]).trim() || null : null);

type BpReview = { reviewId?: unknown; reviewer?: { displayName?: unknown; isAnonymous?: unknown }; starRating?: unknown; comment?: unknown; createTime?: unknown; reviewReply?: unknown };

/**
 * Resumen desde las páginas de reseñas de la Business Profile API (v4). Usa la nota y el total que informa Google;
 * si no vienen, los calcula con lo leído.
 */
export function summarizeBusinessProfile(pages: Array<{ reviews?: BpReview[]; averageRating?: unknown; totalReviewCount?: unknown }>, month: string): ReputationSummary {
  const all: ReviewItem[] = [];
  const seen = new Set<string>();
  for (const page of pages) {
    for (const r of page.reviews ?? []) {
      const id = typeof r.reviewId === "string" ? r.reviewId : null;
      const createdAt = typeof r.createTime === "string" && !Number.isNaN(Date.parse(r.createTime)) ? new Date(r.createTime).toISOString() : null;
      if (!id || !createdAt || seen.has(id)) continue;
      seen.add(id);
      all.push({
        id,
        author: r.reviewer?.isAnonymous ? "Anónimo" : clip(r.reviewer?.displayName, 80) ?? "Usuario de Google",
        rating: starToNumber(r.starRating),
        text: originalText(clip(r.comment, 2000)),
        createdAt,
        replied: Boolean(r.reviewReply),
      });
    }
  }
  all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const first = pages[0] ?? {};
  const rated = all.filter((r) => r.rating != null);
  const apiAvg = typeof first.averageRating === "number" && first.averageRating > 0 ? first.averageRating : null;
  const apiTotal = typeof first.totalReviewCount === "number" ? first.totalReviewCount : null;
  return {
    source: "business_profile",
    rating: roundRating(apiAvg ?? (rated.length ? rated.reduce((s, r) => s + (r.rating ?? 0), 0) / rated.length : null)),
    total: apiTotal ?? all.length,
    newThisMonth: all.filter((r) => chileMonth(r.createdAt) === month).length,
    month,
    latest: all.slice(0, 10),
  };
}

type PlaceReview = { name?: unknown; rating?: unknown; text?: { text?: unknown }; originalText?: { text?: unknown }; authorAttribution?: { displayName?: unknown }; publishTime?: unknown };

/**
 * Resumen desde Places API (New): nota y total públicos. Google entrega como máximo 5 reseñas «relevantes», no las
 * del mes, así que «nuevas este mes» queda en null (no se inventa).
 */
export function summarizePlace(place: { rating?: unknown; userRatingCount?: unknown; reviews?: PlaceReview[] }, month: string): ReputationSummary {
  const latest: ReviewItem[] = (place.reviews ?? []).flatMap((r, i) => {
    const createdAt = typeof r.publishTime === "string" && !Number.isNaN(Date.parse(r.publishTime)) ? new Date(r.publishTime).toISOString() : null;
    if (!createdAt) return [];
    return [{ id: typeof r.name === "string" ? r.name : `place-${i}`, author: clip(r.authorAttribution?.displayName, 80) ?? "Usuario de Google", rating: starToNumber(r.rating), text: clip(r.originalText?.text, 2000) ?? clip(r.text?.text, 2000), createdAt, replied: false }];
  });
  latest.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    source: "places",
    rating: roundRating(typeof place.rating === "number" ? place.rating : null),
    total: typeof place.userRatingCount === "number" ? place.userRatingCount : null,
    newThisMonth: null,
    month,
    latest: latest.slice(0, 10),
  };
}

export const roundRating = (v: number | null) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);

/** 4.7 → «4,7». */
export const formatRating = (v: number | null) => (v == null ? "—" : v.toLocaleString("es-CL", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

/** Identificadores de Google: «accounts/123» y «locations/456» (o el nombre completo de una ubicación). */
export const isAccountName = (v: unknown): v is string => typeof v === "string" && /^accounts\/[0-9]{1,30}$/.test(v);
export const isLocationName = (v: unknown): v is string => typeof v === "string" && /^locations\/[0-9]{1,30}$/.test(v);
export const isPlaceId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{10,300}$/.test(v);

/** Filas del widget «Reseñas de Google» de Inicio: primero la nota y el total, luego las últimas reseñas. */
export function reputationWidgetRows(s: { source: ReviewSource; rating: number | null; total: number | null; newThisMonth: number | null; latest: ReviewItem[] }, max = 5) {
  const stars = (n: number | null) => (n == null ? "Sin nota" : "★".repeat(Math.round(n)) + "☆".repeat(5 - Math.round(n)));
  const head = {
    id: "google-summary",
    primary: `Nota ${formatRating(s.rating)} de 5`,
    secondary: `${s.total == null ? "—" : s.total.toLocaleString("es-CL")} reseñas${s.newThisMonth == null ? "" : ` · ${s.newThisMonth} nuevas este mes`}`,
    status: s.source === "places" ? { label: "Dato público", tone: "info" as const } : { label: "Google", tone: "ok" as const },
  };
  const rows = s.latest.slice(0, max).map((r) => ({
    id: r.id,
    primary: `${stars(r.rating)} ${r.author}`,
    secondary: r.text ? (r.text.length > 90 ? `${r.text.slice(0, 89)}…` : r.text) : undefined,
    meta: new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short" }).format(new Date(r.createdAt)),
    ...(s.source === "business_profile" ? { status: r.replied ? { label: "Respondida", tone: "ok" as const } : { label: "Sin responder", tone: "warn" as const } } : {}),
  }));
  return [head, ...rows];
}
