import { prisma } from "@/lib/prisma";
import { addDaysToDateString } from "@/lib/chileTime";
import type { Cell } from "@/lib/export/xlsx";
import { WEEKDAYS, type Facts } from "@/lib/reportes/panel";
import { REPORT_TABLES, type ReportTable } from "@/lib/reportes/connect";
import { weekdayOf } from "@/lib/chileTime";
import { supplyStates } from "@/server/inventory/supplyStates";
import { loadFacts } from "./panelFacts";

/**
 * Rediseño fase 5 · Tablas para Power BI, Excel y Google Sheets. Columnas elegidas una por una: sin nombre, RUT ni
 * identificador de pacientes, sin notas ni nada clínico, y la hora va sin minutos para que no apunte a una persona.
 */

const STATUS: Record<string, string> = { SCHEDULED: "Agendada", CONFIRMED: "Confirmada", COMPLETED: "Atendida", NO_SHOW: "No vino", CANCELLED: "Cancelada" };
const CHUNK_DAYS = 92;

async function factsInChunks(clinic: { id: string; name: string }, from: string, to: string): Promise<Facts> {
  const out: Facts = { visits: [], money: [], debts: [], expenses: [] };
  for (let d = from; d <= to; d = addDaysToDateString(d, CHUNK_DAYS)) {
    const end = addDaysToDateString(d, CHUNK_DAYS - 1);
    const { facts } = await loadFacts(clinic, d, end < to ? end : to, false);
    for (const k of Object.keys(out) as Array<keyof Facts>) (out[k] as unknown[]).push(...facts[k]);
  }
  return out;
}

export async function reportTable(clinicId: string, table: ReportTable, from: string, to: string): Promise<Cell[][]> {
  const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { id: true, name: true, city: true, _count: { select: { boxes: { where: { isActive: true } } } } } });
  const header = [...REPORT_TABLES.find((t) => t.key === table)!.columns];
  if (table === "sedes") return [header, [clinic.name, clinic.city, clinic._count.boxes]];
  if (table === "insumos") {
    const rows = await supplyStates(clinicId);
    return [header, ...rows.map((s) => [clinic.name, s.name, s.unit, s.total, s.minStock, s.state.days, s.unitCost, s.unitCost === null ? null : s.total * s.unitCost, s.used, s.supplier?.name ?? ""])];
  }
  const f = await factsInChunks(clinic, from, to);
  if (table === "citas")
    return [header, ...f.visits.map((v) => [clinic.name, v.date, WEEKDAYS[weekdayOf(v.date)], v.hour, STATUS[v.status], v.doctor.label, v.treatments.map((t) => t.label).join(" + "), v.agreement.label, v.channel.label, v.minutes, v.firstVisit ? "Sí" : "No"])];
  if (table === "ingresos") {
    // El concepto escrito a mano puede traer un nombre: no se entrega.
    return [
      header,
      ...f.money.map((m) => [clinic.name, m.date, "Ingreso", m.amount, m.doctor.label, m.treatments.map((t) => t.label).join(" + "), m.agreement.label, m.method, ""]),
      ...f.expenses.map((e) => [clinic.name, e.date, "Gasto", e.amount, "", "", "", "", e.category]),
    ];
  }
  const months = new Map<string, { month: string; name: string; visits: number; missed: number; income: number }>();
  const at = (date: string, name: string) => {
    const key = `${date.slice(0, 7)}|${name}`;
    const row = months.get(key) ?? { month: date.slice(0, 7), name, visits: 0, missed: 0, income: 0 };
    months.set(key, row);
    return row;
  };
  for (const v of f.visits)
    for (const t of v.treatments) {
      if (v.status === "COMPLETED") at(v.date, t.label).visits += 1;
      if (v.status === "NO_SHOW") at(v.date, t.label).missed += 1;
    }
  for (const m of f.money) for (const t of m.treatments) at(m.date, t.label).income += Math.round(m.amount / m.treatments.length);
  return [header, ...Array.from(months.values()).sort((a, b) => a.month.localeCompare(b.month) || a.name.localeCompare(b.name, "es")).map((r) => [clinic.name, r.month, r.name, r.visits, r.missed, r.income])];
}
