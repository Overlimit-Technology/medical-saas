// Rediseño fase 5 · Reportes: filtros, detalle, tablas para Power BI y que el total calce con la caja. Con base LOCAL.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { buildCsv } from "../src/lib/export/csv";
import { powerQuery, REPORT_TABLES } from "../src/lib/reportes/connect";
import { applyFilters, historyStart, kpisOf, parseFilters, type Facts, type MoneyFact, type VisitFact } from "../src/lib/reportes/panel";
import { addDaysToDateString, chileDateString, chileStartOfDay } from "../src/lib/chileTime";
import { listOf } from "../src/server/reportes/PanelService";
import { loadFacts } from "../src/server/reportes/panelFacts";
import { reportTable } from "../src/server/reportes/reportTables";
import { loadDebts, loadMoneyRows } from "../src/server/cash/moneyRowsService";
import { flowMovements } from "../src/server/cashflow/CashFlowService";
import { buildFlow } from "../src/lib/cashflow/flow";
import { incomeOf, sumRows } from "../src/lib/cash/moneyRows";

after(() => prisma.$disconnect());

const ref = (id: string) => ({ id, label: id.toUpperCase() });
const tags = (doctor: string, treatment: string) => ({ branch: ref("c"), doctor: ref(doctor), treatments: [ref(treatment)], agreement: ref("none"), channel: ref("web"), date: "2026-12-10" });
const visit = (id: string, doctor: string, treatment: string, status: VisitFact["status"], patientId = id): VisitFact => ({ ...tags(doctor, treatment), id, time: "10:00", hour: 10, minutes: 30, status, patientId, patient: `Paciente ${patientId}`, box: "1", firstVisit: false });
const pay = (id: string, doctor: string, treatment: string, amount: number): MoneyFact => ({ ...tags(doctor, treatment), id, amount, patient: "Ana", method: "Efectivo", concept: "Atención" });
const facts: Facts = {
  visits: [visit("1", "a", "kine", "COMPLETED"), visit("2", "a", "laser", "NO_SHOW"), visit("3", "b", "kine", "COMPLETED", "1")],
  money: [pay("p1", "a", "kine", 10_000), pay("p2", "b", "kine", 5_000)],
  debts: [], expenses: [],
};
const range = { from: "2026-12-01", to: "2026-12-31" };

test("un filtro cruza cifras y lista por igual", () => {
  const f = { ...range, doctor: "a" };
  const cur = applyFilters(facts, f);
  const k = kpisOf(cur, f);
  assert.equal(k.income, 10_000);
  assert.equal(k.expense, null, "los gastos no se reparten por profesional");
  const rows = listOf(cur, "income", { names: true, activeClinicId: "c" });
  assert.equal(rows.reduce((a, r) => a + (r.amount ?? 0), 0), k.income);
  assert.equal(listOf(cur, "noShow", { names: true, activeClinicId: "c" }).length, k.noShow);
  assert.equal(listOf(facts, "patients", { names: true, activeClinicId: "c" }).length, kpisOf(facts, range).patients, "una fila por persona");
});

test("sin permiso de pacientes no salen nombres, y solo se abre la agenda de la sede actual", () => {
  const rows = listOf(facts, "visits", { names: false, activeClinicId: "otra" });
  assert.ok(rows.every((r) => r.title === "Paciente" && r.href === null));
});

test("la historia respeta el plan y las fechas raras no rompen", () => {
  assert.equal(historyStart("total", false, "2026-12-22"), null);
  const start = historyStart("consulta", false, "2026-12-22");
  assert.ok(start);
  const f = parseFilters((k) => (k === "from" ? "2020-01-01" : k === "to" ? "no-es-fecha" : null), "2026-12-22", start);
  assert.ok(f.from >= start! && f.to <= "2026-12-22");
});

test("CSV: comillas y sin fórmulas; la llave de Power BI va en el encabezado, no en la dirección", () => {
  assert.equal(buildCsv([["=1+1", 'a"b', -5, null]], ","), `'=1+1,"a""b",-5,`);
  const q = powerQuery("https://x.cl", "zk_llave", "citas");
  assert.match(q, /Authorization="Bearer zk_llave"/);
  assert.ok(!/RelativePath="[^"]*zk_llave/.test(q) && !/https:[^"]*zk_llave/.test(q));
});

test("lo cobrado en Reportes calza con la caja, y las tablas externas no llevan datos de pacientes", async (t) => {
  const pick = await prisma.appointment.groupBy({ by: ["clinicId"], _count: { _all: true }, orderBy: { _count: { clinicId: "desc" } }, take: 1 });
  if (!pick.length) return t.skip("la base no tiene citas");
  const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: pick[0].clinicId }, select: { id: true, name: true } });
  const to = chileDateString(new Date());
  const from = addDaysToDateString(to, -89);
  const { facts: real } = await loadFacts(clinic, from, to);
  const rows = await loadMoneyRows(clinic.id, chileStartOfDay(from), chileStartOfDay(addDaysToDateString(to, 1)));
  assert.equal(real.money.reduce((a, m) => a + m.amount, 0), sumRows(incomeOf(rows)), "Reportes suma lo mismo que Inicio");
  const debts = await loadDebts(clinic.id);
  assert.equal(real.debts.reduce((a, d) => a + d.amount, 0), debts.reduce((a, d) => a + d.amount, 0), "lo que se debe hoy, de cualquier fecha");
  const flow = buildFlow(await flowMovements(clinic.id, from, to), from, to, "day");
  assert.equal(flow.totals.income, real.money.reduce((a, m) => a + m.amount, 0), "«Entradas y salidas» muestra lo mismo que entró");
  assert.equal(flow.totals.outflow, real.expenses.reduce((a, e) => a + e.amount, 0), "y lo mismo que salió");
  const people = await prisma.patient.findMany({ where: { clinicId: clinic.id }, select: { firstName: true, lastName: true, email: true, phone: true } });
  for (const { key, columns } of REPORT_TABLES) {
    const table = await reportTable(clinic.id, key, from, to);
    assert.ok(table.every((r) => r.length === columns.length), `${key}: mismas columnas en cada fila`);
    const text = buildCsv(table, ",").toLowerCase();
    for (const p of people) {
      assert.ok(!text.includes(`${p.firstName} ${p.lastName}`.toLowerCase()), `${key} trae un nombre`);
      if (p.email) assert.ok(!text.includes(p.email.toLowerCase()), `${key} trae un correo`);
    }
  }
});
