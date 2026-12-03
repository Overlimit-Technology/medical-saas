import { z } from "zod";

/**
 * Campañas del CRM: catálogo compartido por la API y la interfaz. Un registro por campaña, sea de
 * mensajes (WhatsApp, correo) o de anuncios (Meta Ads, Google Ads). En anuncios los resultados se
 * anotan a mano mientras no haya conexión con las plataformas.
 */

export const CHANNELS = ["whatsapp", "email", "meta_ads", "google_ads"] as const;
export type CampaignChannel = (typeof CHANNELS)[number];
export const CHANNEL_LABEL: Record<CampaignChannel, string> = {
  whatsapp: "WhatsApp",
  email: "Correo",
  meta_ads: "Meta Ads",
  google_ads: "Google Ads",
};
export const isAdChannel = (c: string) => c === "meta_ads" || c === "google_ads";

export const OBJECTIVES = ["agendar", "reactivar", "captar", "fidelizar", "promocion", "otro"] as const;
export type CampaignObjective = (typeof OBJECTIVES)[number];
export const OBJECTIVE_LABEL: Record<CampaignObjective, string> = {
  agendar: "Conseguir citas",
  reactivar: "Reactivar pacientes",
  captar: "Captar interesados",
  fidelizar: "Fidelizar",
  promocion: "Promoción",
  otro: "Otro",
};

export const STATUSES = ["draft", "scheduled", "active", "finished"] as const;
export type CampaignStatus = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<CampaignStatus, string> = {
  draft: "Borrador",
  scheduled: "Programada",
  active: "Activa",
  finished: "Finalizada",
};

/**
 * Estado que se muestra: una programada cuya fecha de inicio ya pasó está activa, y una activa (o
 * programada) cuya fecha de término ya pasó está finalizada. Un borrador sigue siendo borrador.
 */
export function effectiveStatus(status: string, startsAt: Date | string | null, endsAt: Date | string | null, now = new Date()): CampaignStatus {
  const s = (STATUSES as readonly string[]).includes(status) ? (status as CampaignStatus) : "draft";
  if (s === "draft" || s === "finished") return s;
  const end = endsAt ? new Date(endsAt) : null;
  if (end && end <= now) return "finished";
  const start = startsAt ? new Date(startsAt) : null;
  if (s === "scheduled" && start && start <= now) return "active";
  return s;
}

const count = z.coerce.number().int().min(0).max(100_000_000).default(0);
const money = z.coerce.number().int().min(0).max(100_000_000_000).nullable().optional();
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.")
  .nullable()
  .optional();
const url = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => !v || /^(https?:\/\/[^\s]+|mailto:[^\s]+|tel:\+?[0-9\s-]+)$/i.test(v), "El enlace tiene que empezar con https://, mailto: o tel:.")
  .nullable()
  .optional();

export const campaignInput = z
  .object({
    name: z.string().trim().min(1, "Ponle un nombre a la campaña.").max(120),
    objective: z.enum(OBJECTIVES).default("agendar"),
    channel: z.enum(CHANNELS),
    segment: z.string().trim().max(300).default(""),
    status: z.enum(STATUSES).default("draft"),
    startsAt: date,
    endsAt: date,
    message: z.string().max(4000).default(""),
    imageUrl: url,
    ctaLabel: z.string().trim().max(40).nullable().optional(),
    ctaUrl: url,
    budget: money,
    spent: money,
    sent: count,
    opened: count,
    replies: count,
    appointments: count,
    impressions: count,
    clicks: count,
    leads: count,
    notes: z.string().max(2000).default(""),
  })
  .refine((v) => !v.startsAt || !v.endsAt || v.endsAt >= v.startsAt, { message: "La fecha de término no puede ser antes del inicio.", path: ["endsAt"] })
  .refine((v) => v.status === "draft" || Boolean(v.startsAt), { message: "Para programarla o activarla, indica la fecha de inicio.", path: ["startsAt"] });
export type CampaignInput = z.infer<typeof campaignInput>;

/** Lo que devuelve la API por cada campaña (las difusiones de correo llegan con source "email"). */
export type CampaignRow = {
  id: string;
  source: "plan" | "email";
  name: string;
  objective: CampaignObjective | null;
  channel: CampaignChannel;
  segment: string;
  status: CampaignStatus;
  startsAt: string | null;
  endsAt: string | null;
  message: string;
  imageUrl: string | null;
  ctaLabel: string | null;
  ctaUrl: string | null;
  budget: number | null;
  spent: number | null;
  sent: number;
  opened: number;
  replies: number | null;
  appointments: number | null;
  impressions: number;
  clicks: number;
  leads: number;
  notes: string;
  updatedAt: string;
};

/** Variables de los mensajes con un ejemplo, para la vista previa. */
export const SAMPLE_VARS = { nombre: "María", nombre_completo: "María José Pérez" };
