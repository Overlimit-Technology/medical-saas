// 1.3 · Widgets de Inicio que antes eran «Próximamente»: reglas con datos semilla (sin base de datos).
import assert from "node:assert/strict";
import { test } from "node:test";
import { METRICS, METRIC_BY_ID, UPCOMING, DOCTOR_FILTERABLE } from "../src/lib/dashboard/catalog";
import {
  adverseBreakdown,
  automationBreakdown,
  consentBreakdown,
  examBreakdown,
  methodsWithDifference,
  npsByDoctor,
  npsOf,
  responseTimes,
  shiftRows,
  stockAlertRows,
  sumByName,
} from "../src/lib/dashboard/moduleMetrics";
import { formatCLP } from "../src/lib/format/clp";

const at = (iso: string) => new Date(iso);
const NEW_METRICS = [
  "waitlist_recovered",
  "waitlist_active",
  "self_rescheduled",
  "confirmations_by_channel",
  "group_sessions",
  "nps_by_doctor",
  "review_feedback",
  "consents_by_status",
  "expenses_by_cost_center",
  "cash_projection",
  "cash_count_by_shift",
  "sales_by_agreement",
  "inventory_alerts",
  "lab_orders",
  "adverse_events",
  "maintenances",
  "automation_runs",
  "response_time",
  "meta_messages",
  "online_payments",
  "prescriptions_issued",
  "google_reviews",
];

test("1.3: cada widget nuevo existe, dice qué cuenta y en qué periodo", () => {
  for (const id of NEW_METRICS) {
    const def = METRIC_BY_ID.get(id);
    assert.ok(def, `falta la métrica ${id}`);
    assert.ok(def.description.length > 40, `${id}: la definición es muy corta`);
    if (def.shape === "trend" || def.shape === "breakdown") assert.match(def.description, /periodo/, `${id}: debe decir que es del periodo`);
    if (def.shape === "snapshot") assert.match(def.description, /hoy|próximos 30 días/, `${id}: debe decir que es una foto de hoy`);
  }
  assert.equal(new Set(METRICS.map((m) => m.id)).size, METRICS.length, "ids únicos");
});

test("1.3: «Próximamente» queda solo en lo que no existe", () => {
  const labels = UPCOMING.map((u) => u.label.toLowerCase()).join(" | ");
  for (const word of ["telemedicina", "sii", "facturas", "ejercicios", "rem", "ia", "contact center", "contralor"]) assert.ok(labels.includes(word), `falta ${word}`);
  assert.equal(UPCOMING.length, 8);
  for (const gone of ["lista de espera", "reseñas", "aperturas de email", "stock", "mantenciones", "automatizaciones", "arqueo", "pagos en línea", "recetas"]) assert.ok(!labels.includes(gone), `${gone} ya es métrica real`);
  assert.ok(DOCTOR_FILTERABLE.has("waitlist_recovered"));
});

test("1.3: NPS por profesional con datos semilla", () => {
  assert.equal(npsOf([10, 9, 8, 6]), 25, "2 promotores y 1 detractor de 4");
  assert.equal(npsOf([]), null);
  const rows = npsByDoctor(
    [
      { doctorId: "dra", score: 10 },
      { doctorId: "dra", score: 9 },
      { doctorId: "drb", score: 3 },
      { doctorId: "drb", score: 8 },
      { doctorId: null, score: 10 },
    ],
    new Map([
      ["dra", "Dra. Rojas"],
      ["drb", "Dr. Soto"],
    ])
  );
  assert.deepEqual(
    rows.map((r) => [r.primary, r.meta, r.status?.label]),
    [
      ["Dra. Rojas", "NPS 100", "Muy bien"],
      ["Sin profesional", "NPS 100", "Muy bien"],
      ["Dr. Soto", "NPS -50", "A mejorar"],
    ]
  );
  assert.match(rows[0].secondary ?? "", /2 respuestas · pocas para concluir/);
});

test("1.3: consentimientos firmados, pendientes, vencidos y anulados", () => {
  const now = at("2026-12-20T12:00:00Z");
  const items = consentBreakdown(
    [
      { status: "SIGNED", expiresAt: at("2026-12-10T00:00:00Z") },
      { status: "PENDING", expiresAt: at("2026-12-25T00:00:00Z") },
      { status: "PENDING", expiresAt: at("2026-12-19T00:00:00Z") },
      { status: "CANCELLED", expiresAt: at("2026-12-25T00:00:00Z") },
    ],
    now
  );
  assert.deepEqual(items.map((i) => [i.label, i.value]), [
    ["Firmados", 1],
    ["Pendientes", 1],
    ["Vencidos sin firmar", 1],
    ["Anulados", 1],
  ]);
});

test("1.3: arqueo por caja y turno", () => {
  assert.deepEqual(methodsWithDifference([{ method: "CASH", expected: 10, counted: 8, difference: -2 }, { method: "DEBIT", expected: 5, counted: 5, difference: 0 }]), ["CASH"]);
  assert.deepEqual(methodsWithDifference({ methods: [{ method: "TRANSFER", difference: 1 }] }), ["TRANSFER"]);
  assert.deepEqual(methodsWithDifference(null), []);
  const rows = shiftRows(
    [
      { id: "a", registerName: "Caja 1", holderName: "Ana", closedAt: at("2026-12-19T22:00:00Z"), expectedTotal: 100_000, countedTotal: 98_000, difference: -2_000, counts: [{ method: "CASH", difference: -2_000 }] },
      { id: "b", registerName: "Caja 2", holderName: "Luis", closedAt: at("2026-12-20T22:00:00Z"), expectedTotal: 50_000, countedTotal: 50_000, difference: 0, counts: [] },
    ],
    () => "fecha"
  );
  assert.deepEqual(rows.map((r) => [r.id, r.meta, r.status?.tone]), [
    ["b", "Cuadró", "ok"],
    ["a", "Faltan $2.000", "err"],
  ]);
  assert.match(rows[1].secondary ?? "", /contado \$98\.000 de \$100\.000 · diferencia en efectivo/);
});

test("1.3: stock e inventario, lo más urgente primero", () => {
  const today = at("2026-12-20T12:00:00Z");
  const rows = stockAlertRows(
    [
      { id: "ok", name: "Gasas", unit: "caja", minStock: 2, stocks: [{ quantity: 10, expiresAt: null }] },
      { id: "low", name: "Guantes", unit: "caja", minStock: 5, stocks: [{ quantity: 3, expiresAt: null }] },
      { id: "out", name: "Alcohol", unit: "frasco", minStock: 1, stocks: [] },
      { id: "exp", name: "Lidocaína", unit: "ampolla", minStock: 0, stocks: [{ quantity: 4, expiresAt: at("2026-12-01T12:00:00Z") }] },
      { id: "soon", name: "Suero", unit: "frasco", minStock: 0, stocks: [{ quantity: 4, expiresAt: at("2027-01-05T12:00:00Z") }] },
    ],
    today
  );
  assert.deepEqual(rows.map((r) => [r.id, r.status?.label]), [
    ["out", "Agotado"],
    ["exp", "Lote vencido"],
    ["low", "Bajo el mínimo"],
    ["soon", "Vence pronto"],
  ]);
});

test("1.3: laboratorio, eventos adversos y automatizaciones por estado", () => {
  assert.deepEqual(examBreakdown(["REQUESTED", "REVIEWED", "REVIEWED", "SENT"]).map((i) => i.value), [1, 1, 0, 2, 0]);
  const ae = adverseBreakdown(["LEVE", "LEVE", "CENTINELA"]);
  assert.equal(ae.find((i) => i.label === "Leve")?.value, 2);
  assert.equal(ae.find((i) => i.label === "Centinela")?.value, 1);
  assert.deepEqual(automationBreakdown(["DONE", "FAILED", "SKIPPED", "RUNNING"], ["done", "waiting", "running"]).map((i) => [i.label, i.value]), [
    ["Completadas", 2],
    ["En curso o esperando", 3],
    ["Omitidas", 1],
    ["Con fallo", 1],
  ]);
});

test("1.3: gastos por centro de costo y ventas por convenio", () => {
  const items = sumByName(
    [
      { amount: 10_000, cc: "Kine" },
      { amount: 5_000, cc: "Kine" },
      { amount: 7_000, cc: null },
    ],
    (r) => r.cc,
    (r) => r.amount,
    "Sin centro de costo"
  );
  assert.deepEqual(items, [
    { label: "Kine", value: 15_000 },
    { label: "Sin centro de costo", value: 7_000 },
  ]);
});

test("1.3: tiempo de respuesta en minutos", () => {
  const t = responseTimes([
    { threadId: "l1", at: at("2026-12-20T12:00:00Z"), direction: "INBOUND" },
    { threadId: "l1", at: at("2026-12-20T12:05:00Z"), direction: "INBOUND" },
    { threadId: "l1", at: at("2026-12-20T12:30:00Z"), direction: "OUTBOUND" },
    { threadId: "l1", at: at("2026-12-20T12:31:00Z"), direction: "OUTBOUND" },
    { threadId: "l2", at: at("2026-12-20T13:00:00Z"), direction: "OUTBOUND" },
    { threadId: "l2", at: at("2026-12-20T13:10:00Z"), direction: "INBOUND" },
    { threadId: "l2", at: at("2026-12-20T13:20:00Z"), direction: "OUTBOUND" },
  ]);
  assert.deepEqual(t.map((x) => x.minutes).sort((a, b) => a - b), [10, 30], "cuenta desde el primer mensaje que esperaba");
});

test("formato de pesos chilenos", () => {
  assert.equal(formatCLP(59_000), "$59.000");
  assert.equal(formatCLP(1_234_567), "$1.234.567");
  assert.equal(formatCLP(-2_000), "-$2.000");
  assert.equal(formatCLP(0), "$0");
});
