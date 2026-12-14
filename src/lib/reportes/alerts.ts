/**
 * F-044 · Alertas de desempeño (reglas puras): qué indicadores cayeron de forma notable en los últimos 30 días
 * contra los 30 anteriores. Solo se alerta con suficiente actividad para que no sea ruido.
 */

export type AlertKpis = {
  net: number;
  completed: number;
  noShowRate: number | null;
  occupancy: number | null;
  retention: number | null;
  avgTicket: number | null;
};

export type PerformanceAlert = { key: "INGRESOS" | "ATENCIONES" | "INASISTENCIA" | "OCUPACION" | "RETENCION" | "TICKET"; title: string };

/** Atenciones mínimas del período anterior para comparar. */
export const MIN_BASE_VISITS = 10;

const pct = (n: number) => `${n} %`;
const clp = (n: number) => new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 }).format(n);
const dropPct = (cur: number, prev: number) => (prev > 0 ? ((prev - cur) / prev) * 100 : 0);

export function performanceAlerts(cur: AlertKpis, prev: AlertKpis): PerformanceAlert[] {
  if (prev.completed < MIN_BASE_VISITS) return [];
  const out: PerformanceAlert[] = [];
  if (prev.net > 0 && dropPct(cur.net, prev.net) >= 20) out.push({ key: "INGRESOS", title: `Bajaron los ingresos: ${clp(cur.net)} contra ${clp(prev.net)} los 30 días anteriores` });
  if (dropPct(cur.completed, prev.completed) >= 20) out.push({ key: "ATENCIONES", title: `Bajaron las atenciones: ${cur.completed} contra ${prev.completed} los 30 días anteriores` });
  if (cur.noShowRate !== null && prev.noShowRate !== null && cur.noShowRate - prev.noShowRate >= 5)
    out.push({ key: "INASISTENCIA", title: `Subieron las inasistencias: ${pct(cur.noShowRate)} contra ${pct(prev.noShowRate)} los 30 días anteriores` });
  if (cur.occupancy !== null && prev.occupancy !== null && prev.occupancy - cur.occupancy >= 10)
    out.push({ key: "OCUPACION", title: `Bajó la ocupación de boxes: ${pct(cur.occupancy)} contra ${pct(prev.occupancy)} los 30 días anteriores` });
  if (cur.retention !== null && prev.retention !== null && prev.retention - cur.retention >= 10)
    out.push({ key: "RETENCION", title: `Bajó la retención: ${pct(cur.retention)} contra ${pct(prev.retention)} los 30 días anteriores` });
  if (cur.avgTicket !== null && prev.avgTicket !== null && dropPct(cur.avgTicket, prev.avgTicket) >= 20)
    out.push({ key: "TICKET", title: `Bajó el ticket promedio: ${clp(cur.avgTicket)} contra ${clp(prev.avgTicket)} los 30 días anteriores` });
  return out;
}
