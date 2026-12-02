import type { CampaignDto } from "@/server/campaigns/CampaignsService";

/** Estado de una campaña según sus fechas (en Chile) y si está archivada. */
export type CampaignStatus = "activa" | "programada" | "terminada" | "archivada";

export const STATUS_LABEL: Record<CampaignStatus, string> = {
  activa: "En curso",
  programada: "Programada",
  terminada: "Terminada",
  archivada: "Archivada",
};

export const STATUS_TONE: Record<CampaignStatus, string> = {
  activa: "bg-success-soft text-success",
  programada: "bg-accent-mist text-accent-strong",
  terminada: "bg-slate-100 text-slate-500",
  archivada: "bg-slate-100 text-slate-400",
};

export const todayChile = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });

export function campaignStatus(c: Pick<CampaignDto, "archived" | "startsOn" | "endsOn">, today: string): CampaignStatus {
  if (c.archived) return "archivada";
  if (c.startsOn && c.startsOn > today) return "programada";
  if (c.endsOn && c.endsOn < today) return "terminada";
  return "activa";
}

const SHORT = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", timeZone: "UTC" });
const day = (iso: string) => SHORT.format(new Date(`${iso}T12:00:00Z`)).replace(".", "");

/** "1 dic – 31 dic", "desde 1 dic", "hasta 31 dic", "Sin fechas". */
export function dateRange(startsOn: string | null, endsOn: string | null) {
  if (startsOn && endsOn) return `${day(startsOn)} – ${day(endsOn)}`;
  if (startsOn) return `desde ${day(startsOn)}`;
  if (endsOn) return `hasta ${day(endsOn)}`;
  return "Sin fechas";
}

export const money = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;
