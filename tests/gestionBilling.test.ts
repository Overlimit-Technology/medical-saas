// Ejecutar: npm run test:gestion
// Reglas puras de los cobros de suscripcion (docs/SUPERADMIN-GESTION.md, 3.2). Sin base de datos.
import assert from "node:assert/strict";
import test from "node:test";
import {
  applyPayment,
  billingDayFromDate,
  canRemind,
  canVoidCharge,
  clampBillingDay,
  daysOverdue,
  dueDateFor,
  effectiveBillingDay,
  generationPeriods,
  parsePaidAt,
  paymentPeriodRange,
  pastDueTransition,
  periodOf,
  planChargeGeneration,
  projectedNextDueDate,
  shiftPeriod,
  shouldMarkOverdue,
  weekStartOf,
  type ChargeableClinic,
} from "../src/server/super-admin/gestion/billingCalc";

const HOUR = 3_600_000;

test("el dia de cobro se acota a 1..28", () => {
  assert.equal(clampBillingDay(31), 28);
  assert.equal(clampBillingDay(0), 1);
  assert.equal(clampBillingDay(15.7), 15);
  // 31-ene a las 12:00 de Chile (15:00 UTC en verano)
  assert.equal(billingDayFromDate(new Date("2026-01-31T15:00:00Z")), 28);
  assert.equal(effectiveBillingDay({ billingDay: null, subscriptionStartedAt: null }), 1);
  assert.equal(effectiveBillingDay({ billingDay: null, subscriptionStartedAt: new Date("2026-03-10T15:00:00Z") }), 10);
});

test("periodo y dia en hora de Chile, no del servidor", () => {
  // 1-dic 01:00 UTC = 30-nov 22:00 en Chile (UTC-3 en verano)
  assert.equal(periodOf(new Date("2026-12-01T01:00:00Z")), "2026-11");
  assert.equal(shiftPeriod("2026-12", 1), "2027-01");
  assert.equal(shiftPeriod("2026-01", -1), "2025-12");
  assert.deepEqual(generationPeriods(new Date("2026-12-15T15:00:00Z")), ["2026-12", "2027-01"]);
});

test("el vencimiento es a las 12:00 hora de Chile del dia de cobro", () => {
  // Noviembre: horario de verano en Chile (UTC-3) -> 15:00 UTC
  assert.equal(dueDateFor("2026-11", 5).toISOString(), "2026-11-05T15:00:00.000Z");
  // Junio: horario de invierno (UTC-4) -> 16:00 UTC
  assert.equal(dueDateFor("2026-06", 5).toISOString(), "2026-06-05T16:00:00.000Z");
  assert.equal(dueDateFor("2026-02", 30).toISOString().slice(0, 10), "2026-02-28");
});

const base: ChargeableClinic = {
  id: "c1",
  isActive: true,
  billingStatus: "ACTIVE",
  monthlyPrice: 50_000,
  planName: "Plan",
  billingDay: 5,
  subscriptionStartedAt: new Date("2026-01-01T15:00:00Z"),
};

test("que sedes generan cobro en un periodo", () => {
  const clinics: ChargeableClinic[] = [
    base,
    { ...base, id: "pastdue", billingStatus: "PAST_DUE" },
    { ...base, id: "trial", billingStatus: "TRIAL" },
    { ...base, id: "canceled", billingStatus: "CANCELED" },
    { ...base, id: "inactive", isActive: false },
    { ...base, id: "free", monthlyPrice: 0 },
    { ...base, id: "noprice", monthlyPrice: null },
    // Empieza despues del vencimiento de noviembre: no genera noviembre, si diciembre.
    { ...base, id: "late", subscriptionStartedAt: new Date("2026-11-20T15:00:00Z") },
  ];
  const plan = planChargeGeneration(clinics, ["2026-11", "2026-12"], new Set());
  const keys = plan.map((c) => `${c.clinicId}:${c.period}`).sort();
  assert.deepEqual(keys, ["c1:2026-11", "c1:2026-12", "late:2026-12", "pastdue:2026-11", "pastdue:2026-12"]);
  const c1 = plan.find((c) => c.clinicId === "c1" && c.period === "2026-11");
  assert.equal(c1?.amount, 50_000);
  assert.equal(c1?.dueDate.toISOString(), "2026-11-05T15:00:00.000Z");
});

test("prueba convertida hoy despues de las 12:00 genera el cobro del periodo actual con vencimiento hoy", () => {
  // 24-nov 17:00 Chile: dia de cobro 24, el vencimiento de noviembre (24-nov 12:00) es anterior a la hora de conversion.
  const converted: ChargeableClinic = { ...base, id: "conv", billingDay: 24, subscriptionStartedAt: new Date("2026-11-24T20:00:00Z") };
  const plan = planChargeGeneration([converted], ["2026-11", "2026-12"], new Set());
  assert.deepEqual(plan.map((c) => c.period), ["2026-11", "2026-12"]);
  assert.equal(plan[0].dueDate.toISOString(), "2026-11-24T15:00:00.000Z");
  assert.equal(shouldMarkOverdue({ status: "PENDING", dueDate: plan[0].dueDate }, new Date("2026-11-24T23:00:00Z")), false);
});

test("no duplica: los cobros existentes (incluso anulados) no se vuelven a crear", () => {
  const first = planChargeGeneration([base], ["2026-11", "2026-12"], new Set());
  assert.equal(first.length, 2);
  const again = planChargeGeneration([base], ["2026-11", "2026-12"], new Set(first.map((c) => `${c.clinicId}:${c.period}`)));
  assert.equal(again.length, 0);
});

test("pendiente pasa a vencido solo cuando su dia (Chile) ya paso", () => {
  const due = dueDateFor("2026-11", 5); // 5-nov 12:00 Chile
  assert.equal(shouldMarkOverdue({ status: "PENDING", dueDate: due }, new Date("2026-11-05T23:00:00Z")), false); // 5-nov 20:00 Chile
  assert.equal(shouldMarkOverdue({ status: "PENDING", dueDate: due }, new Date("2026-11-06T03:30:00Z")), true); // 6-nov 00:30 Chile
  assert.equal(shouldMarkOverdue({ status: "PAID", dueDate: due }, new Date("2026-12-01T15:00:00Z")), false);
  assert.equal(daysOverdue(due, new Date("2026-11-08T15:00:00Z")), 3);
  assert.equal(daysOverdue(due, new Date("2026-11-05T20:00:00Z")), null);
});

test("pago completo marca PAID; parcial conserva el estado; anulado no admite pagos", () => {
  const full = applyPayment({ amount: 50_000, status: "OVERDUE" }, 0, 50_000);
  assert.ok(full.ok && full.status === "PAID" && full.fullyPaid && full.remaining === 0);
  const partial = applyPayment({ amount: 50_000, status: "OVERDUE" }, 0, 20_000);
  assert.ok(partial.ok && partial.status === "OVERDUE" && !partial.fullyPaid && partial.remaining === 30_000);
  const rest = applyPayment({ amount: 50_000, status: "OVERDUE" }, 20_000, 30_000);
  assert.ok(rest.ok && rest.status === "PAID");
  const voided = applyPayment({ amount: 50_000, status: "VOID" }, 0, 50_000);
  assert.ok(!voided.ok && voided.status === 409);
  assert.equal(applyPayment({ amount: 50_000, status: "PENDING" }, 0, 0).ok, false);
  assert.equal(applyPayment({ amount: 50_000, status: "PENDING" }, 0, 100_000_001).ok, false);
});

test("PAST_DUE <-> ACTIVE segun haya vencidos; nunca suspende ni toca pruebas", () => {
  assert.equal(pastDueTransition("ACTIVE", true), "PAST_DUE");
  assert.equal(pastDueTransition("PAST_DUE", false), "ACTIVE");
  assert.equal(pastDueTransition("ACTIVE", false), null);
  assert.equal(pastDueTransition("PAST_DUE", true), null);
  assert.equal(pastDueTransition("TRIAL", true), null);
  assert.equal(pastDueTransition("CANCELED", true), null);
});

test("anular solo pendientes o vencidos sin pagos", () => {
  assert.ok(canVoidCharge({ status: "PENDING" }, 0).ok);
  assert.ok(canVoidCharge({ status: "OVERDUE" }, 0).ok);
  assert.equal(canVoidCharge({ status: "OVERDUE" }, 1).ok, false);
  assert.equal(canVoidCharge({ status: "PAID" }, 0).ok, false);
  assert.equal(canVoidCharge({ status: "VOID" }, 0).ok, false);
});

test("recordatorio: maximo uno cada 24 horas y solo si esta pendiente o vencido", () => {
  const now = new Date("2026-11-24T15:00:00Z");
  assert.ok(canRemind({ status: "OVERDUE", lastReminderAt: null }, now).ok);
  assert.equal(canRemind({ status: "OVERDUE", lastReminderAt: new Date(now.getTime() - 23 * HOUR) }, now).ok, false);
  assert.ok(canRemind({ status: "PENDING", lastReminderAt: new Date(now.getTime() - 24 * HOUR) }, now).ok);
  assert.equal(canRemind({ status: "PAID", lastReminderAt: null }, now).ok, false);
});

test("proximo vencimiento proyectado, semana y fecha de pago", () => {
  assert.equal(projectedNextDueDate(5, new Date("2026-11-24T15:00:00Z")).toISOString().slice(0, 10), "2026-12-05");
  assert.equal(projectedNextDueDate(28, new Date("2026-11-24T15:00:00Z")).toISOString().slice(0, 10), "2026-11-28");
  assert.equal(weekStartOf(new Date("2026-11-26T15:00:00Z")), "2026-11-23"); // jueves -> lunes
  assert.equal(weekStartOf(new Date("2026-11-29T15:00:00Z")), "2026-11-23"); // domingo -> lunes anterior
  const now = new Date("2026-11-24T15:00:00Z");
  assert.ok(parsePaidAt("2026-11-24", now));
  assert.equal(parsePaidAt("2026-11-25", now), null);
  assert.equal(parsePaidAt("24-11-2026", now), null);
});

test("sobrepago: cobro ya pagado o monto mayor al saldo se rechaza (409) salvo permiso explicito", () => {
  const paid = applyPayment({ amount: 30_000, status: "PAID" }, 30_000, 5_000);
  assert.ok(!paid.ok && paid.status === 409);
  const over = applyPayment({ amount: 30_000, status: "PENDING" }, 20_000, 15_000);
  assert.ok(!over.ok && over.status === 409 && /saldo pendiente/.test(over.error));
  const exact = applyPayment({ amount: 30_000, status: "PENDING" }, 20_000, 10_000);
  assert.ok(exact.ok && exact.fullyPaid);
  const allowed = applyPayment({ amount: 30_000, status: "PAID" }, 30_000, 5_000, { allowOverpayment: true });
  assert.ok(allowed.ok && allowed.paidTotal === 35_000 && allowed.status === "PAID");
  // Aun con permiso, un cobro anulado no admite pagos.
  assert.equal(applyPayment({ amount: 30_000, status: "VOID" }, 0, 1, { allowOverpayment: true }).ok, false);
});

test("fecha de pago: rechaza fechas que no existen", () => {
  const now = new Date("2026-11-24T15:00:00Z");
  assert.equal(parsePaidAt("2026-02-31", now), null);
  assert.equal(parsePaidAt("2026-02-29", now), null); // 2026 no es bisiesto
  assert.equal(parsePaidAt("2026-13-01", now), null);
  assert.equal(parsePaidAt("2026-00-10", now), null);
  assert.ok(parsePaidAt("2024-02-29", now)); // bisiesto
  assert.equal(parsePaidAt("2026-02-28", now)?.toISOString().slice(0, 10), "2026-02-28");
});

test("proximo cobro proyectado salta los periodos que ya tienen cobro", () => {
  const now = new Date("2026-11-24T15:00:00Z");
  // Dia de cobro 24 (hoy): sin cobros, el de hoy; con 2026-11 ya cobrado (p. ej. pagado), el de diciembre.
  assert.equal(projectedNextDueDate(24, now).toISOString().slice(0, 10), "2026-11-24");
  assert.equal(projectedNextDueDate(24, now, "2026-11").toISOString().slice(0, 10), "2026-12-24");
  assert.equal(projectedNextDueDate(24, now, "2026-12").toISOString().slice(0, 10), "2027-01-24");
  // Un cobro antiguo no adelanta nada.
  assert.equal(projectedNextDueDate(24, now, "2026-09").toISOString().slice(0, 10), "2026-11-24");
});

test("rango de periodos para crear un cobro al registrar un pago", () => {
  const range = paymentPeriodRange(new Date("2026-03-10T15:00:00Z"), new Date("2026-11-24T15:00:00Z"));
  assert.deepEqual(range, { min: "2026-03", max: "2027-11" });
});
