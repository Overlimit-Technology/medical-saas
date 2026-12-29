import type { Area } from "@/lib/booking/areas";

export type Doctor = { id: string; name: string; specialty: string; area: Area };
export type Reason = { id: string; name: string; area: string | null; deposit: number | null };
export type ClinicInfo = { name: string; address: string | null; phone: string | null; hours: string; slotMinutes: number };
export type Slot = { doctorId: string; date: string; time: string; startAt: string; endAt: string; doctorName?: string; /** Motivos que a esa hora no se pueden hacer. */ full?: string[] };
/** F-017: cupo de una sesión grupal que la sede ofrece en línea. */
export type GroupOffer = { id: string; title: string; doctorName: string; startAt: string; endAt: string; seatsLeft: number };
export type Deposit = { checkoutUrl: string; amount: number; holdMinutes: number; expiresAt: string };
export type Confirmation = { when: string; doctorName: string; clinicName: string; deposit?: Deposit | null };

/** «Cualquier profesional» de la atención elegida. */
export const ANY = "any";
/** Hasta cuántos días hacia adelante se puede reservar, y cuántos se piden cada vez. */
export const DAYS_AHEAD = 30;
export const WINDOW = 14;

export const card = "rounded-3xl border border-line bg-surface p-5 shadow-sm";
export const title = "text-[17px] font-semibold text-ink";
export const labelClass = "flex flex-col gap-1 text-[13px] font-medium text-ink-2";
export const inputClass =
  "h-11 w-full rounded-xl border border-ink-3/50 bg-surface px-3.5 text-[15px] text-ink outline-none transition focus:border-accent focus:ring-2 focus:ring-accent";
export const linkClass = "text-[14px] font-medium text-accent-deep underline underline-offset-2";
export const primary = "h-12 w-full rounded-full bg-accent text-[15px] font-semibold text-on-accent transition hover:bg-accent-strong disabled:opacity-60";
/** Una opción para tocar: atención, profesional, día u hora. */
export const pick = (on: boolean) =>
  `rounded-2xl border px-4 py-3 text-left transition ${on ? "border-accent bg-accent-mist ring-1 ring-accent" : "border-line bg-surface hover:border-accent hover:bg-accent-mist"}`;

export const clp = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;
export const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Fecha de hoy en Chile (YYYY-MM-DD) y suma de días sobre ese formato. */
export const chileToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date());
export const plusDays = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

// Se usa mediodía para que la fecha no cambie por zona horaria.
const at = (date: string) => new Date(`${date}T12:00:00`);
export const formatDay = (date: string) => new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long" }).format(at(date));
export const dayParts = (date: string) => ({
  weekday: new Intl.DateTimeFormat("es-CL", { weekday: "short" }).format(at(date)).replace(".", ""),
  day: String(at(date).getDate()),
  month: new Intl.DateTimeFormat("es-CL", { month: "short" }).format(at(date)).replace(".", ""),
});

/** Fecha y hora de una sesión grupal en hora de Chile («Martes 15 de diciembre, 18:00 a 19:00»). */
export function groupWhen(g: GroupOffer) {
  const tz = { timeZone: "America/Santiago" } as const;
  const day = new Intl.DateTimeFormat("es-CL", { ...tz, weekday: "long", day: "numeric", month: "long" }).format(new Date(g.startAt));
  const hm = (iso: string) => new Intl.DateTimeFormat("es-CL", { ...tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  return cap(`${day}, ${hm(g.startAt)} a ${hm(g.endAt)}`);
}

/** PA01: campaña (`c`) y `utm_*` del enlace con que llegó la persona, para medir campañas (FI01). */
export function bookingOrigin() {
  if (typeof window === "undefined") return undefined;
  const q = new URLSearchParams(window.location.search);
  const read = (k: string) => q.get(k)?.trim().slice(0, 120) || undefined;
  const o = { campaign: read("c"), utmSource: read("utm_source"), utmMedium: read("utm_medium"), utmCampaign: read("utm_campaign") };
  return Object.values(o).some(Boolean) ? o : undefined;
}

export async function request<T>(url: string, body: unknown, fallback: string): Promise<T> {
  const res = await fetch(url, body === null ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  if (!json?.ok) throw new Error(json?.error ?? fallback);
  return json as T;
}
export const messageOf = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);
