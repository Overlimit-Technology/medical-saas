import type { EventFrequency } from "@/lib/events/recurrence";

/** Un evento tal como lo devuelve /api/events (ver EventsService.serialize). */
export type EventItem = {
  id: string;
  slug: string;
  title: string;
  description: string;
  coverUrl: string | null;
  location: "CLINIC" | "OTHER";
  boxId: string | null;
  boxName: string | null;
  locationText: string | null;
  locationLabel: string;
  startAt: string;
  endAt: string;
  frequency: EventFrequency;
  frequencyLabel: string;
  hostId: string | null;
  hostName: string | null;
  createdById: string;
  createdByName: string;
  capacity: number | null;
  campaignId: string | null;
  campaignName: string | null;
  status: "SCHEDULED" | "CANCELLED";
  next: { startAt: string; endAt: string } | null;
  live: boolean;
  taken: number;
  waitlist: number;
  can: { manage: boolean; registrations: boolean };
};

export type EventOptions = {
  boxes: { id: string; name: string }[];
  hosts: { id: string; name: string; role: string }[];
  campaigns: { id: string; name: string }[];
};

export type RegistrationStatus = "REGISTERED" | "WAITLIST" | "CANCELLED" | "ATTENDED" | "NO_SHOW";

export type Registration = {
  id: string;
  occurrenceAt: string;
  status: RegistrationStatus;
  firstName: string;
  lastName: string;
  run: string;
  email: string | null;
  phone: string | null;
  patientId: string | null;
  leadId: string | null;
  source: string | null;
  createdAt: string;
};

export const eventUrl = (slug: string) => (typeof window === "undefined" ? `/e/${slug}` : `${window.location.origin}/e/${slug}`);
export const promotionUrl = (slug: string) => (typeof window === "undefined" ? `/p/${slug}` : `${window.location.origin}/p/${slug}`);

/** Una promoción tal como la devuelve /api/promotions (ver PromotionsService). */
export type PromotionItem = {
  id: string;
  slug: string;
  title: string;
  description: string;
  coverUrl: string | null;
  highlight: string | null;
  validUntil: string | null;
  validUntilDate: string | null;
  ctaUrl: string | null;
  campaignId: string | null;
  campaignName: string | null;
  archived: boolean;
  expired: boolean;
  createdByName: string;
  createdAt: string;
  can: { manage: boolean };
};

/** Lo que se comparte o se envía: un evento o una promoción. */
export type Shareable = { kind: "event"; item: EventItem } | { kind: "promotion"; item: PromotionItem };

/** Canales para los links con medición (?ref=...). */
export const CHANNELS = [
  { key: "whatsapp", label: "WhatsApp" },
  { key: "instagram", label: "Instagram" },
  { key: "facebook", label: "Facebook" },
  { key: "tiktok", label: "TikTok" },
  { key: "email", label: "Correo" },
] as const;

type CampaignStats = { views: number; visitors: number; ctaClicks: number; registrations: number; attended: number; newPatients: number; emailsSent: number };

/** Una campaña tal como la devuelve /api/campaigns (ver CampaignsService). */
export type CampaignItem = {
  id: string;
  name: string;
  goal: string;
  startsOn: string | null;
  endsOn: string | null;
  budget: number | null;
  archived: boolean;
  createdAt: string;
  events: { id: string; title: string; slug: string; status: string }[];
  promotions: { id: string; title: string; slug: string; archived: boolean }[];
  stats: CampaignStats & { costPerNewPatient: number | null };
  items: (CampaignStats & { id: string; kind: "event" | "promotion"; title: string; slug: string })[];
  bySource: { key: string; label: string; views: number; registrations: number }[];
  can: { manage: boolean };
};

/** Estado de los envíos masivos de la sede (/api/clinic-settings/mass-messaging). */
export type MassStatus = {
  enabled: boolean;
  provider: "resend" | "gmail";
  maxRecipients: number;
  patients: { total: number; consented: number; emailable: number };
  /** Puede prender los envíos en Configuración. */
  isAdmin: boolean;
  /** Puede hacer campañas; `canSend` es lo mismo con los envíos ya prendidos. */
  canRun: boolean;
  canSend: boolean;
  /** Además responde WhatsApp: puede mandarle la campaña a quienes ya escribieron. */
  canWhatsApp: boolean;
  /** Ve pacientes: puede elegirlos según con quién se atienden. */
  seesPatients: boolean;
};
