// Ejecutar: npm run test:gestion
import assert from "node:assert/strict";
import test from "node:test";
import { deriveClientStatus, statusFilterWhere, trialDaysLeft } from "../src/server/super-admin/gestion/clientStatus";
import { planClinicAction, clinicActionSchema, type CommercialClinic } from "../src/server/super-admin/clinicActions";

const now = new Date("2026-11-24T15:00:00Z");
const DAY = 86_400_000;

test("suspendido gana a cualquier estado comercial", () => {
  for (const billingStatus of ["TRIAL", "ACTIVE", "PAST_DUE"] as const) {
    const s = deriveClientStatus({ isActive: false, billingStatus, trialEndsAt: null }, now);
    assert.equal(s.status, "SUSPENDIDO");
    assert.equal(s.label, "Suspendido");
  }
});

test("cancelado sin acceso: estado SUSPENDIDO con etiqueta Cancelado", () => {
  const s = deriveClientStatus({ isActive: false, billingStatus: "CANCELED", trialEndsAt: null }, now);
  assert.equal(s.status, "SUSPENDIDO");
  assert.equal(s.label, "Cancelado");
});

test("prueba vigente muestra los dias que quedan y prueba vencida lo dice", () => {
  const vigente = deriveClientStatus({ isActive: true, billingStatus: "TRIAL", trialEndsAt: new Date(now.getTime() + 5 * DAY) }, now);
  assert.equal(vigente.status, "EN_PRUEBA");
  assert.equal(vigente.note, "Prueba: 5 días");
  const unDia = deriveClientStatus({ isActive: true, billingStatus: "TRIAL", trialEndsAt: new Date(now.getTime() + 3_600_000) }, now);
  assert.equal(unDia.note, "Prueba: 1 día");
  const vencida = deriveClientStatus({ isActive: true, billingStatus: "TRIAL", trialEndsAt: new Date(now.getTime() - DAY) }, now);
  assert.equal(vencida.status, "EN_PRUEBA");
  assert.equal(vencida.note, "Prueba vencida");
  assert.equal(trialDaysLeft(null, now), null);
});

test("pago vencido y activo", () => {
  assert.equal(deriveClientStatus({ isActive: true, billingStatus: "PAST_DUE", trialEndsAt: null }, now).status, "PAGO_VENCIDO");
  assert.equal(deriveClientStatus({ isActive: true, billingStatus: "ACTIVE", trialEndsAt: null }, now).status, "ACTIVO");
});

test("los filtros SQL coinciden con el estado derivado", () => {
  assert.deepEqual(statusFilterWhere("suspendido"), { isActive: false });
  assert.deepEqual(statusFilterWhere("prueba"), { isActive: true, billingStatus: "TRIAL" });
  assert.deepEqual(statusFilterWhere("vencido"), { isActive: true, billingStatus: "PAST_DUE" });
  assert.deepEqual(statusFilterWhere("todos"), {});
});

// Acciones extendidas (compatibles con las antiguas).
const active: CommercialClinic = { isActive: true, billingStatus: "ACTIVE", monthlyPrice: 50_000, trialEndsAt: null, subscriptionStartedAt: now };

test("suspender guarda motivo, nota y fecha; sin motivo usa OTRO", () => {
  const s = planClinicAction(active, { action: "suspend", reason: "FALTA_PAGO", note: "  Tres meses sin pagar " }, now);
  assert.ok(s.ok);
  if (!s.ok) return;
  assert.equal(s.action, "CLINIC_SUSPEND");
  assert.equal(s.event, "SUPERADMIN_CLINIC_SUSPEND");
  assert.equal(s.data.suspensionReason, "FALTA_PAGO");
  assert.equal(s.data.suspensionNote, "Tres meses sin pagar");
  assert.equal(s.data.suspendedAt, now);
  const plain = planClinicAction(active, { action: "suspend" }, now);
  assert.ok(plain.ok && plain.data.suspensionReason === "OTRO");
});

test("reactivar limpia la suspension y fija el plazo pedido", () => {
  const suspended = { ...active, isActive: false };
  const grace = planClinicAction(suspended, { action: "reactivate", until: "GRACE_7" }, now);
  assert.ok(grace.ok && grace.data.graceUntil?.getTime() === now.getTime() + 7 * DAY && grace.data.suspensionReason === null);
  const due = new Date("2026-12-05T15:00:00Z");
  const next = planClinicAction(suspended, { action: "reactivate", until: "NEXT_CHARGE" }, now, { nextChargeDueDate: due });
  assert.ok(next.ok && next.data.graceUntil === due);
  const none = planClinicAction(suspended, { action: "reactivate" }, now);
  assert.ok(none.ok && none.data.graceUntil === null && none.data.isActive === true);
});

test("cambiar plan: copia nombre y precio, respeta applyPlanPrice y rechaza planes inactivos", () => {
  const plan = { id: "p1", name: "Profesional", monthlyPrice: 80_000, isActive: true };
  const a = planClinicAction(active, { action: "change_plan", planId: "p1" }, now, { plan });
  assert.ok(a.ok && a.data.planId === "p1" && a.data.planName === "Profesional" && a.data.monthlyPrice === 80_000);
  const b = planClinicAction(active, { action: "change_plan", planId: "p1", applyPlanPrice: false }, now, { plan });
  assert.ok(b.ok && b.data.monthlyPrice === undefined);
  assert.equal(planClinicAction(active, { action: "change_plan", planId: "p1" }, now, { plan: { ...plan, isActive: false } }).ok, false);
  assert.equal(planClinicAction(active, { action: "change_plan", planId: "p2" }, now, { plan }).ok, false);
});

test("convertir la prueba fija el dia de cobro (acotado a 28)", () => {
  const trial: CommercialClinic = { ...active, billingStatus: "TRIAL", trialEndsAt: now, subscriptionStartedAt: null };
  const r = planClinicAction(trial, { action: "end_trial", outcome: "convert" }, new Date("2026-01-30T15:00:00Z"));
  assert.ok(r.ok && r.data.billingDay === 28);
});

test("el esquema acepta los cuerpos antiguos y rechaza campos desconocidos", () => {
  assert.equal(clinicActionSchema.safeParse({ action: "suspend" }).success, true);
  assert.equal(clinicActionSchema.safeParse({ action: "suspend", reason: "NADA" }).success, false);
  assert.equal(clinicActionSchema.safeParse({ action: "suspend", hack: true }).success, false);
  assert.equal(clinicActionSchema.safeParse({ action: "reactivate", note: "x".repeat(501) }).success, false);
  assert.equal(clinicActionSchema.safeParse({ action: "change_plan", planId: "abc" }).success, true);
});
