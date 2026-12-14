/**
 * F-043 · Reservas online por campaña. La reserva guarda el parámetro `c` del enlace y los `utm_*`
 * (PA01/FI01); aquí se agrupan por origen para Reportes y el Excel. Función pura, sin base.
 */

export type OriginRow = {
  patientId: string;
  status: string;
  bookingCampaign: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
};

export type CampaignStats = {
  key: string;
  campaign: string;
  channel: string;
  booked: number;
  bookedPrev: number;
  completed: number;
  noShow: number;
  cancelled: number;
  newPatients: number;
};

const clean = (s: string | null | undefined) => (s ?? "").trim().slice(0, 80);

/** Campaña y canal legibles: `c` manda; si no, `utm_campaign`. El canal es `utm_source` (y `utm_medium` si viene). */
export function originOf(row: Pick<OriginRow, "bookingCampaign" | "utmSource" | "utmMedium" | "utmCampaign">) {
  const campaign = clean(row.bookingCampaign) || clean(row.utmCampaign);
  const source = clean(row.utmSource);
  const medium = clean(row.utmMedium);
  const channel = source ? (medium ? `${source} / ${medium}` : source) : "";
  if (!campaign && !channel) return null;
  return { key: `${campaign.toLowerCase()}|${channel.toLowerCase()}`, campaign: campaign || "Sin nombre de campaña", channel: channel || "Sin canal" };
}

/**
 * Agrupa las reservas del período (y cuenta las del anterior para comparar). `firstTimers` son los
 * pacientes cuya primera cita es una de estas reservas: cuentan como pacientes nuevos de esa campaña.
 */
export function campaignStats(current: OriginRow[], previous: OriginRow[], firstTimers: Set<string>): CampaignStats[] {
  const map = new Map<string, CampaignStats>();
  const counted = new Set<string>();
  const get = (row: OriginRow) => {
    const o = originOf(row);
    if (!o) return null;
    let s = map.get(o.key);
    if (!s) {
      s = { key: o.key, campaign: o.campaign, channel: o.channel, booked: 0, bookedPrev: 0, completed: 0, noShow: 0, cancelled: 0, newPatients: 0 };
      map.set(o.key, s);
    }
    return s;
  };
  for (const row of current) {
    const s = get(row);
    if (!s) continue;
    s.booked += 1;
    if (row.status === "COMPLETED") s.completed += 1;
    else if (row.status === "NO_SHOW") s.noShow += 1;
    else if (row.status === "CANCELLED") s.cancelled += 1;
    // Un paciente nuevo se cuenta una vez, en la primera campaña por la que llegó en el período.
    if (firstTimers.has(row.patientId) && !counted.has(row.patientId)) {
      counted.add(row.patientId);
      s.newPatients += 1;
    }
  }
  for (const row of previous) {
    const s = get(row);
    if (s) s.bookedPrev += 1;
  }
  return Array.from(map.values()).sort((a, b) => b.booked - a.booked || b.bookedPrev - a.bookedPrev || a.campaign.localeCompare(b.campaign, "es"));
}
