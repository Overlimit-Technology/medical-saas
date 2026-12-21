/**
 * F-066 · Lectura de los reportes: qué subió, qué bajó y qué conviene revisar. Se arma con reglas sobre cifras
 * agregadas de la sede (sin pacientes) para que sirva sin IA; la IA, si hay clave, solo lo redacta mejor.
 * Sin base de datos: se prueba solo.
 */

export type Kpis = {
  income: number;
  expense: number;
  net: number;
  completed: number;
  noShow: number;
  cancelled: number;
  noShowRate: number | null;
  occupancy: number | null;
  newPatients: number;
  avgTicket: number | null;
  recurrence: number | null;
  retention: number | null;
};

export type ReportDigestInput = {
  periodo: string;
  current: { from: string; to: string };
  previous: { from: string; to: string };
  kpis: Kpis;
  prev: Kpis;
  byDoctor: Array<{ name: string; completed: number; completedPrev: number; noShow: number; cancelled: number }>;
  byResource?: Array<{ name: string; occupancy: number | null }>;
};

export type Insight = { tone: "good" | "warn" | "info"; title: string; detail: string };

const clp = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;
const change = (cur: number, prev: number) => (prev === 0 ? null : Math.round(((cur - prev) / Math.abs(prev)) * 100));

/** Hallazgos ordenados: primero lo que pide atención, después lo bueno. Como mucho 6. */
export function reportInsights(d: ReportDigestInput): Insight[] {
  const k = d.kpis;
  const p = d.prev;
  const out: Insight[] = [];

  const inc = change(k.income, p.income);
  if (inc !== null && Math.abs(inc) >= 10) {
    out.push(
      inc > 0
        ? { tone: "good", title: `Los ingresos subieron ${inc} %`, detail: `${clp(k.income)} contra ${clp(p.income)} el período anterior.` }
        : { tone: "warn", title: `Los ingresos bajaron ${Math.abs(inc)} %`, detail: `${clp(k.income)} contra ${clp(p.income)}. Revisa si bajaron las atenciones o el ticket promedio.` }
    );
  }
  if (k.net < 0) out.push({ tone: "warn", title: "Los egresos superan a los ingresos", detail: `Neto ${clp(k.net)} (egresos ${clp(k.expense)}).` });

  if (k.noShowRate !== null && k.noShowRate >= 15) {
    const up = p.noShowRate !== null && k.noShowRate > p.noShowRate;
    out.push({ tone: "warn", title: `Inasistencia alta: ${k.noShowRate} %`, detail: `${k.noShow} pacientes no llegaron${up ? ` (antes ${p.noShowRate} %)` : ""}. Activa la confirmación y los recordatorios por WhatsApp o correo.` });
  }

  const att = change(k.completed, p.completed);
  if (att !== null && Math.abs(att) >= 15) {
    out.push(att > 0 ? { tone: "good", title: `${att} % más atenciones`, detail: `${k.completed} atenciones contra ${p.completed}.` } : { tone: "warn", title: `${Math.abs(att)} % menos atenciones`, detail: `${k.completed} atenciones contra ${p.completed}.` });
  }

  if (k.occupancy !== null && k.occupancy < 40) out.push({ tone: "info", title: `Ocupación de boxes baja: ${k.occupancy} %`, detail: "Hay espacio para más horas: campañas, lista de espera o abrir la reserva en línea." });
  else if (k.occupancy !== null && k.occupancy >= 85) out.push({ tone: "info", title: `Boxes casi llenos: ${k.occupancy} %`, detail: "Conviene revisar horarios o sumar un box antes de perder pacientes." });

  const np = change(k.newPatients, p.newPatients);
  if (np !== null && Math.abs(np) >= 20) out.push(np > 0 ? { tone: "good", title: `${np} % más pacientes nuevos`, detail: `${k.newPatients} contra ${p.newPatients}.` } : { tone: "warn", title: `${Math.abs(np)} % menos pacientes nuevos`, detail: `${k.newPatients} contra ${p.newPatients}. Revisa las campañas y la reserva en línea.` });

  // Profesional con más inasistencias (si destaca).
  const worst = [...d.byDoctor].filter((x) => x.completed + x.noShow >= 5).sort((a, b) => b.noShow / (b.completed + b.noShow) - a.noShow / (a.completed + a.noShow))[0];
  if (worst) {
    const rate = Math.round((worst.noShow / (worst.completed + worst.noShow)) * 100);
    if (rate >= 20) out.push({ tone: "warn", title: `${worst.name}: ${rate} % de inasistencia`, detail: `${worst.noShow} de ${worst.completed + worst.noShow} citas. Revisa sus recordatorios y horarios.` });
  }

  if (k.retention !== null && p.retention !== null && k.retention - p.retention <= -10) out.push({ tone: "warn", title: `Volvieron menos pacientes: ${k.retention} %`, detail: `Antes volvía el ${p.retention} %. Un recordatorio de control puede ayudar.` });

  const order = { warn: 0, good: 1, info: 2 } as const;
  return out.sort((a, b) => order[a.tone] - order[b.tone]).slice(0, 6);
}

/** Texto compacto con las cifras para la IA: solo agregados y nombres de profesionales, nunca pacientes. */
export function reportDigest(d: ReportDigestInput): string {
  const k = d.kpis;
  const p = d.prev;
  const row = (label: string, a: number | null, b: number | null, f: (n: number) => string = String) => `- ${label}: ${a === null ? "s/d" : f(a)} (antes ${b === null ? "s/d" : f(b)})`;
  const pctf = (n: number) => `${n} %`;
  const lines = [
    `Período: ${d.current.from} a ${d.current.to}; anterior: ${d.previous.from} a ${d.previous.to}.`,
    row("Ingresos", k.income, p.income, clp),
    row("Egresos", k.expense, p.expense, clp),
    row("Neto", k.net, p.net, clp),
    row("Atenciones", k.completed, p.completed),
    row("Inasistencias", k.noShow, p.noShow),
    row("Tasa de inasistencia", k.noShowRate, p.noShowRate, pctf),
    row("Canceladas", k.cancelled, p.cancelled),
    row("Ocupación de boxes", k.occupancy, p.occupancy, pctf),
    row("Pacientes nuevos", k.newPatients, p.newPatients),
    row("Ticket promedio", k.avgTicket, p.avgTicket, clp),
    row("Recurrencia", k.recurrence, p.recurrence, pctf),
    row("Retención", k.retention, p.retention, pctf),
  ];
  if (d.byDoctor.length) {
    lines.push("Por profesional (atendidas, antes, inasistencias, canceladas):");
    for (const x of d.byDoctor.slice(0, 15)) lines.push(`- ${x.name}: ${x.completed}, ${x.completedPrev}, ${x.noShow}, ${x.cancelled}`);
  }
  const res = (d.byResource ?? []).filter((r) => r.occupancy !== null).slice(0, 15);
  if (res.length) {
    lines.push("Ocupación por recurso:");
    for (const r of res) lines.push(`- ${r.name}: ${r.occupancy} %`);
  }
  return lines.join("\n");
}
