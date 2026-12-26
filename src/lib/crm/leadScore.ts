import { z } from "zod";

/**
 * Puntuación de oportunidades (D-182), con reglas que define cada sede: cada regla que se cumple suma
 * (o resta) puntos y el total queda entre 0 y 100. Solo usa datos de contactabilidad, nunca clínicos.
 * Se calcula en el navegador con los datos que ya trae el embudo (no hay que guardar nada por interesado).
 */

export const SCORE_FIELDS = ["channel", "priority", "tag", "email", "phone", "budget", "recent", "stale", "consent", "aiHot", "converted"] as const;
export type ScoreField = (typeof SCORE_FIELDS)[number];

export const ruleSchema = z.object({
  id: z.string().max(40),
  field: z.enum(SCORE_FIELDS),
  value: z.string().max(60).default(""),
  points: z.number().int().min(-50).max(50),
});
export type ScoreRule = z.infer<typeof ruleSchema>;
export const rulesSchema = z.array(ruleSchema).max(30);

export const SCORE_FIELD_LABEL: Record<ScoreField, string> = {
  channel: "Llegó por el canal",
  priority: "Tiene prioridad",
  tag: "Tiene la etiqueta",
  email: "Tiene correo",
  phone: "Tiene teléfono",
  budget: "Valor estimado de al menos",
  recent: "Tuvo contacto en los últimos días",
  stale: "Sin contacto hace más de (días)",
  consent: "Aceptó recibir mensajes",
  aiHot: "La IA lo marca caliente",
  converted: "Ya es paciente",
};
export const SCORE_NEEDS_VALUE: Record<ScoreField, boolean> = { channel: true, priority: true, tag: true, email: false, phone: false, budget: true, recent: true, stale: true, consent: false, aiHot: false, converted: false };

export const DEFAULT_SCORE_RULES: ScoreRule[] = [
  { id: "r1", field: "channel", value: "whatsapp", points: 15 },
  { id: "r2", field: "channel", value: "instagram", points: 10 },
  { id: "r3", field: "priority", value: "urgent", points: 25 },
  { id: "r4", field: "priority", value: "high", points: 15 },
  { id: "r5", field: "email", value: "", points: 5 },
  { id: "r6", field: "phone", value: "", points: 10 },
  { id: "r7", field: "budget", value: "100000", points: 15 },
  { id: "r8", field: "recent", value: "7", points: 20 },
  { id: "r9", field: "consent", value: "", points: 5 },
  { id: "r10", field: "aiHot", value: "", points: 15 },
  { id: "r11", field: "stale", value: "30", points: -20 },
];

export type ScoreInput = {
  channel: string;
  priority: string;
  tags: string[];
  email: string;
  phone: string;
  estimatedBudget: number | null;
  lastTouch: string | null;
  createdAt: string;
  consent?: boolean | null;
  aiTemperature?: string | null;
  converted: boolean;
};

const daysSince = (iso: string | null, now: Date) => (iso ? (now.getTime() - new Date(iso).getTime()) / 86_400_000 : Infinity);

export function ruleMatches(r: ScoreRule, l: ScoreInput, now: Date): boolean {
  const v = r.value.trim().toLowerCase();
  const n = Number(r.value);
  switch (r.field) {
    case "channel":
      return l.channel.toLowerCase() === v;
    case "priority":
      return l.priority === v;
    case "tag":
      return l.tags.some((t) => t.toLowerCase() === v);
    case "email":
      return Boolean(l.email.trim());
    case "phone":
      return Boolean(l.phone.replace(/\D/g, ""));
    case "budget":
      return (l.estimatedBudget ?? 0) >= (Number.isFinite(n) ? n : Infinity);
    case "recent":
      return daysSince(l.lastTouch, now) <= (Number.isFinite(n) ? n : 0);
    case "stale":
      return daysSince(l.lastTouch ?? l.createdAt, now) > (Number.isFinite(n) ? n : Infinity);
    case "consent":
      return l.consent === true;
    case "aiHot":
      return l.aiTemperature === "HOT";
    case "converted":
      return l.converted;
  }
}

export function leadScore(l: ScoreInput, rules: ScoreRule[], now: Date): number {
  const total = rules.reduce((a, r) => a + (ruleMatches(r, l, now) ? r.points : 0), 0);
  return Math.max(0, Math.min(100, total));
}

export type ScoreBand = "alta" | "media" | "baja";
export const scoreBand = (s: number): ScoreBand => (s >= 60 ? "alta" : s >= 30 ? "media" : "baja");
export const SCORE_BAND_TONE: Record<ScoreBand, string> = { alta: "bg-success-soft text-success", media: "bg-amber-50 text-amber-700", baja: "bg-slate-100 text-slate-500" };
