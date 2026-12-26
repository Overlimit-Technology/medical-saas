/**
 * Puntuación de interacción (0-100) con decaimiento, como el "engagement scoring" de Seedly: cada
 * interacción suma puntos que pierden la mitad de su valor cada 14 días. Así quien escribió ayer pesa
 * más que quien escribió hace dos meses, sin que nadie tenga que bajarle el puntaje a mano.
 *
 * Funciones puras: las usan la API de Contactos (servidor) y el detalle del interesado (navegador).
 * Solo considera contactabilidad (mensajes, notas, etapas, citas agendadas o atendidas, eventos):
 * nunca datos clínicos (Ley 20.584).
 */

export type EngagementKind =
  | "inbound"
  | "outbound"
  | "note"
  | "stageForward"
  | "created"
  | "appointmentBooked"
  | "appointmentAttended"
  | "eventSignup"
  | "won"
  | "emailOpened"
  | "emailClicked";

/** Lo que vale cada interacción recién ocurrida. Que la persona escriba vale más que escribirle. */
export const ENGAGEMENT_POINTS: Record<EngagementKind, number> = {
  inbound: 6,
  outbound: 1,
  note: 1,
  stageForward: 5,
  created: 4,
  appointmentBooked: 10,
  appointmentAttended: 8,
  eventSignup: 6,
  won: 10,
  // Campañas de correo (D-181): abrir suma poco, hacer clic suma más.
  emailOpened: 2,
  emailClicked: 4,
};

export const ENGAGEMENT_HALF_LIFE_DAYS = 14;

export type EngagementEvent = { kind: EngagementKind; at: string | Date };

export function engagementScore(events: readonly EngagementEvent[], now: Date): number {
  let raw = 0;
  for (const e of events) {
    const at = typeof e.at === "string" ? new Date(e.at) : e.at;
    const t = at.getTime();
    if (!Number.isFinite(t)) continue;
    const ageDays = Math.max(0, (now.getTime() - t) / 86_400_000);
    raw += ENGAGEMENT_POINTS[e.kind] * Math.pow(0.5, ageDays / ENGAGEMENT_HALF_LIFE_DAYS);
  }
  // Curva suave: ~20 puntos frescos dan 63; nunca pasa de 100.
  return Math.round(100 * (1 - Math.exp(-raw / 20)));
}

export type EngagementTier = "caliente" | "tibia" | "fresca" | "fria";

export function engagementTier(score: number): EngagementTier {
  return score >= 70 ? "caliente" : score >= 45 ? "tibia" : score >= 20 ? "fresca" : "fria";
}

export const ENGAGEMENT_TIER_LABEL: Record<EngagementTier, string> = {
  caliente: "Interés alto",
  tibia: "Interés medio",
  fresca: "Interés bajo",
  fria: "Sin movimiento",
};

/** Tono (clases de Tailwind) de cada nivel: rojo suave, ámbar, turquesa, gris. */
export const ENGAGEMENT_TIER_TONE: Record<EngagementTier, string> = {
  caliente: "bg-[#fdecec] text-[#be123c]",
  tibia: "bg-[#fdf3e1] text-[#a14806]",
  fresca: "bg-accent-mist text-accent-strong",
  fria: "bg-slate-100 text-slate-500",
};

type LeadLike = {
  createdAt: string | Date;
  converted?: boolean;
  messages: ReadonlyArray<{ direction: string; createdAt: string | Date }>;
  notes: ReadonlyArray<{ createdAt: string | Date }>;
  activities: ReadonlyArray<{ type: string; toValue?: string | null; createdAt: string | Date }>;
};

/** Interacciones de un interesado a partir de sus mensajes, notas y cambios de etapa. */
export function leadEngagementEvents(lead: LeadLike): EngagementEvent[] {
  const events: EngagementEvent[] = [{ kind: "created", at: lead.createdAt }];
  for (const m of lead.messages) events.push({ kind: m.direction === "inbound" ? "inbound" : "outbound", at: m.createdAt });
  for (const n of lead.notes) events.push({ kind: "note", at: n.createdAt });
  for (const a of lead.activities) {
    if (a.type === "moved" && !(a.toValue ?? "").toLowerCase().includes("perdid")) events.push({ kind: "stageForward", at: a.createdAt });
    if (a.type === "converted") events.push({ kind: "won", at: a.createdAt });
  }
  return events;
}

export function leadEngagement(lead: LeadLike, now: Date) {
  const score = engagementScore(leadEngagementEvents(lead), now);
  return { score, tier: engagementTier(score) };
}
