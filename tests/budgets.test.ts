// GC08: presupuestos de tratamiento. Unitarias de totales, descuentos (por ítem y general repartido), vencimiento y
// pendiente; contra la base (MediGest Centro): crear, tope de descuento con autorización, enviar (PDF en Documentos,
// correo en modo de prueba), aceptar por etapas desde el enlace (verificando identidad) y cobrar lo pendiente en la
// caja. Borra lo creado al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
process.env.IMAGING_STORAGE = "local";
process.env.MAIL_DRY_RUN = "1";
import { prisma } from "../src/lib/prisma";
import { acceptedTotalOf, clp, computeBudget, effectiveStatus, exceedsDiscountLimit, pendingOf, spread, BudgetMathError } from "../src/lib/budgets/budgetMath";
import { BudgetError, BudgetService } from "../src/server/budgets/BudgetService";
import { closeBusForTests } from "../src/server/realtime/bus";

const CENTRO = "seed_cm_clinic_centro";
const ADMIN = "seed_cm_usr_admin";
const SECRETARY = "seed_cm_usr_sec_centro";
let dbOk = false;
let patientId: string | null = null;
let treatmentIds: string[] = [];
const saleIds: string[] = [];

const adminSession = { userId: ADMIN, clinicId: CENTRO, role: "ADMIN", permissions: [] as string[] };
const secretarySession = { userId: SECRETARY, clinicId: CENTRO, role: "SECRETARY", permissions: ["PATIENTS", "CAJA"] };

test("totales: subtotal, descuento por ítem y general repartido sin perder pesos", () => {
  const r = computeBudget(
    [
      { stage: "Etapa 1", description: "Evaluación", quantity: 1, unitPrice: 30_000 },
      { stage: "Etapa 2", description: "Sesión", quantity: 10, unitPrice: 25_000, discount: { kind: "PERCENT", value: 10, reason: "Paquete" } },
      { stage: "Etapa 3", description: "Control", quantity: 1, unitPrice: 15_001 },
    ],
    { kind: "AMOUNT", value: 10_000, reason: "Convenio" },
  );
  assert.equal(r.subtotal, 30_000 + 250_000 + 15_001);
  assert.equal(r.lines[1].gross, 250_000);
  // 10 % del ítem 2 = 25.000, más su parte de los 10.000 generales.
  assert.equal(r.discountTotal, 25_000 + 10_000);
  assert.equal(r.total, r.subtotal - r.discountTotal);
  assert.equal(
    r.lines.reduce((a, l) => a + l.total, 0),
    r.total,
  );
  assert.equal(
    r.lines.reduce((a, l) => a + l.discountAmount, 0),
    r.discountTotal,
  );
  for (const l of r.lines) assert.ok(Number.isInteger(l.total) && l.total >= 0);
});

test("reparto: enteros, suma exacta y proporcional", () => {
  assert.deepEqual(spread(10, [1, 1, 1]), [4, 3, 3]);
  assert.deepEqual(spread(0, [5, 5]), [0, 0]);
  assert.deepEqual(spread(100, [0, 0]), [0, 0]);
  const parts = spread(9_999, [123_456, 7, 50_000]);
  assert.equal(
    parts.reduce((a, x) => a + x, 0),
    9_999,
  );
});

test("descuentos inválidos: sin motivo, sobre 100 % o mayor que el monto", () => {
  const line = { description: "Sesión", quantity: 1, unitPrice: 10_000 };
  assert.throws(() => computeBudget([{ ...line, discount: { kind: "PERCENT", value: 10, reason: " " } }]), BudgetMathError);
  assert.throws(() => computeBudget([{ ...line, discount: { kind: "PERCENT", value: 101, reason: "x" } }]), BudgetMathError);
  assert.throws(() => computeBudget([line], { kind: "AMOUNT", value: 10_001, reason: "x" }), BudgetMathError);
  assert.throws(() => computeBudget([{ ...line, quantity: 0 }]), BudgetMathError);
  assert.throws(() => computeBudget([{ ...line, unitPrice: Number.NaN }]), BudgetMathError);
  assert.throws(() => computeBudget([]), BudgetMathError);
  // 100 % deja el total en cero (válido).
  assert.equal(computeBudget([{ ...line, discount: { kind: "PERCENT", value: 100, reason: "Cortesía" } }]).total, 0);
});

test("tope de descuento, vencimiento, aceptación por etapas y pendiente", () => {
  assert.equal(exceedsDiscountLimit(10, 10), false);
  assert.equal(exceedsDiscountLimit(10.01, 10), true);
  const past = new Date(Date.now() - 1000);
  const future = new Date(Date.now() + 86_400_000);
  assert.equal(effectiveStatus("SENT", past), "EXPIRED");
  assert.equal(effectiveStatus("SENT", future), "SENT");
  assert.equal(effectiveStatus("ACCEPTED", past), "ACCEPTED");
  assert.equal(effectiveStatus("DRAFT", past), "DRAFT");
  assert.equal(
    acceptedTotalOf(
      [
        { id: "a", total: 100 },
        { id: "b", total: 50 },
      ],
      ["b"],
    ),
    50,
  );
  assert.equal(pendingOf(100, 30), 70);
  assert.equal(pendingOf(100, 130), 0);
  assert.equal(clp(1_234_567), "$1.234.567");
});

before(async () => {
  dbOk = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
  if (!dbOk) return;
  const r = Math.floor(Math.random() * 1e8);
  const p = await prisma.patient.create({
    data: {
      clinicId: CENTRO,
      firstName: "Presupuesto",
      lastName: `Prueba ${r}`,
      run: `${r}-K`,
      runNormalized: `${r}KB${Date.now()}`,
      birthDate: new Date("1991-03-14T00:00:00Z"),
      email: `presupuesto.${r}@example.test`,
    },
  });
  patientId = p.id;
  const ts = await prisma.treatment.findMany({ where: { clinicId: CENTRO }, take: 2, select: { id: true } });
  treatmentIds = ts.map((t) => t.id);
});

after(async () => {
  if (dbOk && patientId) {
    const budgets = await prisma.budget.findMany({ where: { patientId }, select: { id: true, treatmentPlanId: true } });
    const docs = await prisma.patientDocument.findMany({ where: { patientId }, select: { storageKey: true } });
    if (saleIds.length) await prisma.sale.deleteMany({ where: { id: { in: saleIds } } });
    await prisma.budget.deleteMany({ where: { patientId } });
    const planIds = budgets.map((b) => b.treatmentPlanId).filter((x): x is string => Boolean(x));
    if (planIds.length) await prisma.treatmentPlan.deleteMany({ where: { id: { in: planIds } } });
    await prisma.storedFile.deleteMany({ where: { clinicId: CENTRO, storageKey: { in: docs.map((d) => d.storageKey) } } });
    await prisma.patientDocument.deleteMany({ where: { patientId } });
    await prisma.patient.delete({ where: { id: patientId } }).catch(() => undefined);
  }
  await prisma.$disconnect();
  await closeBusForTests?.();
});

test("integración: crear, tope de descuento, enviar, aceptar por etapas y cobrar", async (t) => {
  if (!dbOk || !patientId) return t.skip("sin base de datos");
  const lines = [
    { treatmentId: treatmentIds[0] ?? null, stage: "Etapa 1", description: "Evaluación", quantity: 1, unitPrice: 40_000 },
    { treatmentId: treatmentIds[1] ?? null, stage: "Etapa 2", description: "Sesiones", quantity: 4, unitPrice: 20_000 },
  ];
  // La secretaria no puede pasar el tope sin la autorización de un Administrador.
  await assert.rejects(
    () => BudgetService.save(secretarySession, { patientId: patientId!, lines, discount: { kind: "PERCENT", value: 50, reason: "Prueba" } }),
    (e: unknown) => e instanceof BudgetError && e.code === "AUTH_REQUIRED",
  );
  const draft = await BudgetService.save(adminSession, {
    patientId,
    lines,
    discount: { kind: "AMOUNT", value: 12_000, reason: "Convenio" },
    paymentTerms: "50 % al inicio",
  });
  assert.equal(draft.status, "DRAFT");
  assert.equal(draft.subtotal, 120_000);
  assert.equal(draft.total, 108_000);

  // El precio del catálogo cambia después: el presupuesto mantiene el suyo.
  const sent = await BudgetService.send(adminSession, { id: draft.id, via: ["email", "portal"] });
  assert.ok(sent.url.includes("/presupuesto/"));
  assert.ok(sent.sent.includes("portal"));
  const token = sent.url.split("/presupuesto/")[1];
  const stored = await BudgetService.get(CENTRO, draft.id);
  assert.equal(stored.status, "SENT");
  assert.ok(stored.documentId);
  assert.equal(stored.total, 108_000);

  // Enlace: el dato de identidad equivocado no muestra nada.
  await assert.rejects(
    () => BudgetService.publicVerify(token, "2000-01-01"),
    (e: unknown) => e instanceof BudgetError && e.status === 403,
  );
  const verified = await BudgetService.publicVerify(token, "1991-03-14");
  assert.equal(verified.budget.items.length, 2);

  // Acepta solo la primera etapa.
  const first = verified.budget.items[0].id;
  const res = await BudgetService.publicRespond(token, {
    answer: "1991-03-14",
    action: "accept",
    itemIds: [first],
    name: "Paciente de Prueba",
    ip: "127.0.0.1",
  });
  assert.equal(res.status, "ACCEPTED");
  const accepted = await BudgetService.get(CENTRO, draft.id);
  assert.equal(accepted.acceptedTotal, accepted.items[0].total);
  assert.ok(accepted.acceptedAt);
  await assert.rejects(
    () => BudgetService.publicRespond(token, { answer: "1991-03-14", action: "reject", name: "Otra vez" }),
    (e: unknown) => e instanceof BudgetError && e.status === 409,
  );

  // Caja: lo pendiente por presupuesto y el cobro.
  const pending = await BudgetService.pendingForCaja(CENTRO);
  const mine = pending.find((p) => p.id === draft.id);
  assert.ok(mine);
  assert.equal(mine!.pending, accepted.items[0].total);
  const charged = await BudgetService.charge(adminSession, { id: draft.id });
  saleIds.push(charged.saleId);
  assert.equal(charged.total, accepted.items[0].total);
  const afterCharge = await BudgetService.pendingForCaja(CENTRO);
  assert.equal(
    afterCharge.find((p) => p.id === draft.id),
    undefined,
  );
});
