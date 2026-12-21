// F-066: lectura de los reportes por reglas y el texto para la IA. Sin base de datos.
import assert from "node:assert/strict";
import test from "node:test";
import { reportDigest, reportInsights, type Kpis, type ReportDigestInput } from "../src/lib/reportes/reportInsights";

const base: Kpis = { income: 1_000_000, expense: 200_000, net: 800_000, completed: 100, noShow: 5, cancelled: 3, noShowRate: 5, occupancy: 60, newPatients: 20, avgTicket: 10_000, recurrence: 50, retention: 40 };
const input = (kpis: Partial<Kpis>, prev: Partial<Kpis> = {}, byDoctor: ReportDigestInput["byDoctor"] = []): ReportDigestInput => ({
  periodo: "mes",
  current: { from: "2026-11-22", to: "2026-12-21" },
  previous: { from: "2026-10-23", to: "2026-11-21" },
  kpis: { ...base, ...kpis },
  prev: { ...base, ...prev },
  byDoctor,
});

test("sin cambios relevantes no inventa hallazgos", () => {
  assert.deepEqual(reportInsights(input({})), []);
});

test("bajas e inasistencia van primero; subidas después", () => {
  const r = reportInsights(input({ income: 700_000, noShow: 25, noShowRate: 20, newPatients: 30 }, { noShowRate: 8 }));
  assert.equal(r[0].tone, "warn");
  assert.match(r[0].title, /ingresos bajaron 30 %/);
  assert.ok(r.some((x) => /Inasistencia alta: 20 %/.test(x.title) && /antes 8 %/.test(x.detail)));
  assert.equal(r.at(-1)?.tone, "good");
  assert.match(r.at(-1)!.title, /50 % más pacientes nuevos/);
});

test("profesional con mucha inasistencia, ocupación y neto negativo", () => {
  const r = reportInsights(input({ occupancy: 30, net: -50_000 }, {}, [{ name: "Dra. Paz", completed: 8, completedPrev: 9, noShow: 4, cancelled: 0 }, { name: "Dr. Soto", completed: 2, completedPrev: 1, noShow: 2, cancelled: 0 }]));
  assert.ok(r.some((x) => x.title === "Dra. Paz: 33 % de inasistencia"));
  assert.ok(!r.some((x) => x.title.startsWith("Dr. Soto")), "con menos de 5 citas no se destaca");
  assert.ok(r.some((x) => /Ocupación de boxes baja: 30 %/.test(x.title)));
  assert.ok(r.some((x) => /egresos superan/.test(x.title)));
});

test("el texto para la IA trae cifras y profesionales, sin ids", () => {
  const t = reportDigest(input({}, {}, [{ name: "Dra. Paz", completed: 8, completedPrev: 9, noShow: 1, cancelled: 0 }]));
  assert.match(t, /- Ingresos: \$1\.000\.000 \(antes \$1\.000\.000\)/);
  assert.match(t, /- Dra\. Paz: 8, 9, 1, 0/);
  assert.doesNotMatch(t, /patient|paciente id/i);
});
