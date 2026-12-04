// Comparación entre sucursales (sedes) del Administrador. Reglas puras: las usan el servidor, la pantalla
// y las pruebas. Los indicadores de cada sede salen de Reportes (getReportes), así las cifras coinciden.

export type BranchKpis = {
  income: number;
  expense: number;
  net: number;
  completed: number;
  noShow: number;
  cancelled: number;
  noShowRate: number | null;
  occupancy: number | null;
  newPatients: number;
};

export type BranchRow = { clinicId: string; name: string; kpis: BranchKpis; prev: BranchKpis };

export type MetricKey = "net" | "completed" | "occupancy" | "noShowRate" | "newPatients";

export const METRICS: Array<{ key: MetricKey; label: string; lowerIsBetter?: boolean; kind: "clp" | "count" | "pct" }> = [
  { key: "net", label: "Ingresos netos", kind: "clp" },
  { key: "completed", label: "Atenciones", kind: "count" },
  { key: "occupancy", label: "Ocupación de boxes", kind: "pct" },
  { key: "noShowRate", label: "Inasistencia", kind: "pct", lowerIsBetter: true },
  { key: "newPatients", label: "Pacientes nuevos", kind: "count" },
];

export type BranchAlert = { clinicId: string; name: string; tone: "warning" | "danger"; text: string };

const rate = (noShow: number, completed: number) => (completed + noShow > 0 ? Math.round((noShow / (completed + noShow)) * 100) : null);

/** Totales de todas las sedes. La ocupación es el promedio de las sedes que tienen boxes. */
export function totalsOf(rows: BranchKpis[]): BranchKpis {
  const sum = (k: keyof BranchKpis) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  const occ = rows.map((r) => r.occupancy).filter((x): x is number => x !== null);
  const completed = sum("completed");
  const noShow = sum("noShow");
  return {
    income: sum("income"),
    expense: sum("expense"),
    net: sum("net"),
    completed,
    noShow,
    cancelled: sum("cancelled"),
    noShowRate: rate(noShow, completed),
    occupancy: occ.length ? Math.round(occ.reduce((a, b) => a + b, 0) / occ.length) : null,
    newPatients: sum("newPatients"),
  };
}

/**
 * La mejor sede de cada indicador (solo con 2 o más sedes con dato; con empate no se destaca ninguna,
 * para no premiar al azar).
 */
export function leadersOf(rows: BranchRow[]): Partial<Record<MetricKey, string>> {
  const out: Partial<Record<MetricKey, string>> = {};
  for (const m of METRICS) {
    const withValue = rows.filter((r) => r.kpis[m.key] !== null);
    if (withValue.length < 2) continue;
    const sorted = [...withValue].sort((a, b) => (m.lowerIsBetter ? (a.kpis[m.key] as number) - (b.kpis[m.key] as number) : (b.kpis[m.key] as number) - (a.kpis[m.key] as number)));
    if (sorted[0].kpis[m.key] === sorted[1].kpis[m.key]) continue;
    out[m.key] = sorted[0].clinicId;
  }
  return out;
}

/** Cambio porcentual contra el período anterior (null si antes era 0 o no hay dato). */
export function changePct(current: number | null, previous: number | null) {
  if (current === null || previous === null || previous === 0) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 100);
}

/**
 * Avisos para el Administrador, en lenguaje de clínica:
 * - ingresos que bajan 20 % o más contra el período anterior,
 * - inasistencia 10 puntos sobre el total de la red (con al menos 10 citas, para no alarmar con 1 o 2),
 * - ocupación bajo 40 % en una sede con boxes,
 * - una sede sin atenciones en el período.
 */
export function alertsOf(rows: BranchRow[]): BranchAlert[] {
  const alerts: BranchAlert[] = [];
  const total = totalsOf(rows.map((r) => r.kpis));
  for (const r of rows) {
    const k = r.kpis;
    const drop = changePct(k.net, r.prev.net);
    if (drop !== null && drop <= -20 && r.prev.net > 0) {
      alerts.push({ clinicId: r.clinicId, name: r.name, tone: drop <= -40 ? "danger" : "warning", text: `Los ingresos bajaron ${Math.abs(drop)} % contra el período anterior.` });
    }
    if (rows.length > 1 && k.noShowRate !== null && total.noShowRate !== null && k.completed + k.noShow >= 10 && k.noShowRate >= total.noShowRate + 10) {
      alerts.push({ clinicId: r.clinicId, name: r.name, tone: "warning", text: `Inasistencia de ${k.noShowRate} %, sobre el ${total.noShowRate} % del total. Revisa los recordatorios de esta sede.` });
    }
    if (k.occupancy !== null && k.occupancy < 40) {
      alerts.push({ clinicId: r.clinicId, name: r.name, tone: "warning", text: `Ocupación de boxes de ${k.occupancy} %: hay horas libres para campañas o reserva online.` });
    }
    if (k.completed === 0 && r.prev.completed > 0) {
      alerts.push({ clinicId: r.clinicId, name: r.name, tone: "danger", text: "No registró atenciones en el período." });
    }
  }
  return alerts;
}
