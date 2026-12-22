// Rediseño fase 2: reglas de los widgets de insumos, equipos, eventos, sala kine y sucursales.
import assert from "node:assert/strict";
import test from "node:test";
import { canAccessRoute } from "../src/lib/navigation";
import { DEFAULT_LAYOUTS, METRICS, METRIC_BY_ID, layoutSchema } from "../src/lib/dashboard/catalog";
import { branchRows, daysLeft, equipmentBreakdown, kineRoomRows, runningOutRows, upcomingEventRows, usedUnits, withoutNextRows } from "../src/lib/dashboard/operationMetrics";

const now = new Date("2026-12-22T15:00:00Z"); // 12:00 en Chile
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);

test("insumos: calcula para cuántos días queda y ordena por urgencia", () => {
  const p = (id: string, qty: number, minStock = 0, age = 200) => ({ id, name: id, unit: "caja", minStock, createdAt: ago(age), stocks: [{ quantity: qty, expiresAt: null }] });
  const out = (productId: string, quantity: number) => ({ productId, kind: "OUT", quantity: -quantity });
  const rows = runningOutRows([p("alcohol", 100), p("guantes", 6), p("vendas", 0), p("nuevo", 1, 5, 3), p("gasas", 12)], [out("guantes", 90), out("gasas", 90), out("alcohol", 90), out("nuevo", 2)], now);
  assert.deepEqual(rows.map((r) => r.id), ["vendas", "guantes", "gasas", "nuevo"]);
  assert.equal(rows[1].secondary, "Alcanza para unos 6 días");
  assert.equal(rows[1].status?.label, "Pide ya");
  assert.equal(rows[2].status?.label, "Se acaba");
  assert.match(rows[3].secondary!, /no hay consumo/);
});

test("insumos: un traslado no es consumo, un conteo a la baja sí, y un lote vencido no cuenta", () => {
  assert.equal(usedUnits([{ productId: "a", kind: "TRANSFER", quantity: -5 }, { productId: "a", kind: "ADJUST", quantity: -3 }, { productId: "a", kind: "ADJUST", quantity: 9 }]).get("a"), 3);
  assert.equal(daysLeft(10, 0, ago(100), now), null);
  assert.equal(runningOutRows([{ id: "x", name: "x", unit: "u", minStock: 0, createdAt: ago(100), stocks: [{ quantity: 9, expiresAt: ago(5) }] }], [], now)[0].status?.label, "Agotado");
});

test("equipos: siempre los tres colores del semáforo, en orden", () => {
  assert.deepEqual(equipmentBreakdown(["ok", "ok", "overdue", null]).map((i) => i.value), [2, 0, 1]);
});

test("eventos: inscritos, cupos, espera y asistencia de la última vez", () => {
  const startAt = new Date("2026-12-10T21:00:00Z");
  const e = { id: "e", title: "Taller", capacity: 2, startAt, endAt: new Date(startAt.getTime() + 3_600_000), frequency: "WEEKLY" as const };
  const next = new Date("2026-12-24T21:00:00Z");
  const r = (occurrenceAt: Date, status: string) => ({ eventId: "e", occurrenceAt, status });
  const rows = upcomingEventRows([e], [r(startAt, "ATTENDED"), r(startAt, "NO_SHOW"), r(next, "REGISTERED"), r(next, "REGISTERED"), r(next, "WAITLIST")], now);
  assert.equal(rows[0].meta, "24 dic");
  assert.equal(rows[0].secondary, "18:00 · 2 de 2 cupos · 1 en espera · la última vez llegaron 1 de 2");
  assert.equal(rows[0].status?.label, "Lleno");
  assert.equal(rows[1].status?.label, "Quedan 2");
  assert.ok(rows.length <= 5);
});

test("sala kine: primero lo sin cerrar, luego en sala y al final por llegar", () => {
  const t = (min: number) => new Date(now.getTime() + min * 60_000);
  const a = (id: string, start: number, arrived: number | null, status = "CONFIRMED") => ({ id, doctorId: "k", status, arrivedAt: arrived === null ? null : t(arrived), startAt: t(start), endAt: t(start + 40), patient: id, doctor: "K", box: "" });
  const { inRoom, rows } = kineRoomRows([a("tarde", -10, null), a("luego", 60, null), a("sesion", -10, -15), a("abierta", -90, -95), a("lista", -60, -60, "COMPLETED"), a("espera", 10, -5)], now);
  assert.deepEqual(rows.map((r) => r.id), ["abierta", "sesion", "espera", "tarde", "luego"]);
  assert.deepEqual(rows.map((r) => r.status?.label), ["Sin cerrar", "En sesión · quedan 30 min", "Espera hace 5 min", "No ha llegado", "Por llegar"]);
  assert.equal(inRoom, 2);
});

test("sin próxima sesión: una fila por paciente, quien lleva más tiempo primero", () => {
  const p = (patientId: string, lastAt: Date | null) => ({ patientId, patient: patientId, phone: null, plan: "Plan", lastAt });
  const rows = withoutNextRows([p("nuevo", null), p("a", ago(3)), p("b", ago(20)), p("a", ago(40))], now);
  assert.deepEqual(rows.map((r) => [r.id, r.status?.label]), [["b", "Hace 20 días"], ["a", "Hace 3 días"], ["nuevo", "No ha empezado"]]);
});

test("sucursales: ordena por ingresos y no inventa el cambio sin periodo anterior", () => {
  const rows = branchRows([{ id: "1", name: "A", income: 100, previousIncome: 0, occupancy: null }, { id: "2", name: "B", income: 90 * 2, previousIncome: 200, occupancy: 50 }]);
  assert.deepEqual(rows.map((r) => r.primary), ["B", "A"]);
  assert.equal(rows[0].status?.label, "Baja 10 %");
  assert.equal(rows[1].status, undefined);
});

test("cada widget lleva a una pantalla que la administración puede abrir, y el Inicio original es válido", () => {
  for (const m of METRICS) if (m.href) assert.notEqual(canAccessRoute(m.href, { role: "ADMIN", permissions: [] }), false, `${m.id} → ${m.href}`);
  for (const l of Object.values(DEFAULT_LAYOUTS)) {
    assert.ok(layoutSchema.safeParse(l).success);
    for (const w of l.widgets) assert.ok(METRIC_BY_ID.has(w.metric), w.metric);
  }
});

test("un acceso directo admite acciones, pero no direcciones de otros sitios", () => {
  const base = DEFAULT_LAYOUTS.clinica;
  const ok = (href: string) => layoutSchema.safeParse({ ...base, widgets: [{ ...base.widgets[0], metric: "shortcut", chart: "shortcut", link: { href, label: "Ir" } }] }).success;
  assert.equal(ok("/agenda?nuevo=1"), true);
  for (const bad of ["//malo.cl", "https://malo.cl", "/agenda?x=javascript:alert(1)", "/\\malo.cl"]) assert.equal(ok(bad), false, bad);
});
