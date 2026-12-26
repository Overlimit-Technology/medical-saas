// OP04: flujo de caja. Unitarias del agrupado, la tendencia, la asistencia y la proyección a 30 días; y, contra la base
// de desarrollo en MediGest Centro, que un cobro, una devolución, un ingreso suelto y un egreso del turno mueven el
// flujo de hoy en lo esperado (se compara antes y después). Crea sus propios usuarios y caja, y los borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { hashPassword } from "../src/lib/password";
import { chileDateString } from "../src/lib/chileTime";
import { attendanceRate, bucketKeys, buildFlow, projectFlow, trendOf, type Movement } from "../src/lib/cashflow/flow";

test("agrupa por día y por mes, con saldo acumulado y sin saltar días", () => {
  const mv: Movement[] = [
    { date: "2026-11-30", amount: 10000, source: "caja", category: "Efectivo" },
    { date: "2026-12-01", amount: 20000, source: "caja", category: "Débito" },
    { date: "2026-12-01", amount: 5000, source: "gasto", category: "Insumos" },
    { date: "2026-12-03", amount: 2000, source: "devolucion" },
    { date: "2026-12-03", amount: 15000, source: "convenio", category: "Isapre X" },
    { date: "2026-12-05", amount: 99999, source: "caja", category: "Efectivo" }, // fuera del período
  ];
  const f = buildFlow(mv, "2026-11-30", "2026-12-03", "day");
  assert.deepEqual(
    f.buckets.map((b) => [b.key, b.income, b.outflow, b.net, b.cumulative]),
    [
      ["2026-11-30", 10000, 0, 10000, 10000],
      ["2026-12-01", 20000, 5000, 15000, 25000],
      ["2026-12-02", 0, 0, 0, 25000],
      ["2026-12-03", 13000, 0, 13000, 38000], // la devolución se resta de lo que entró
    ],
  );
  assert.deepEqual(f.totals, { income: 43000, outflow: 5000, net: 38000 });
  assert.deepEqual(
    f.bySource.map((x) => [x.source, x.total]),
    [
      ["caja", 30000],
      ["convenio", 15000],
      ["devolucion", 2000],
      ["gasto", 5000],
    ],
  );
  assert.deepEqual(f.incomeByMethod[0], { name: "Débito", total: 20000 });
  assert.ok(f.incomeByMethod.some((x) => x.name === "Convenios" && x.total === 15000));
  assert.deepEqual(
    f.outflowByCategory.map((x) => x.name),
    ["Insumos"],
  );
  const m = buildFlow(mv, "2026-11-01", "2026-12-31", "month");
  assert.deepEqual(
    m.buckets.map((b) => [b.key, b.income, b.outflow]),
    [
      ["2026-11", 10000, 0],
      ["2026-12", 132999, 5000],
    ],
  );
  assert.deepEqual(bucketKeys("2026-11-15", "2027-02-01", "month"), ["2026-11", "2026-12", "2027-01", "2027-02"]);
  assert.equal(bucketKeys("2026-12-30", "2027-01-02", "day").length, 4);
});

test("tendencia: segunda mitad contra la primera", () => {
  assert.equal(trendOf([{ net: 100 }, { net: 100 }, { net: 150 }, { net: 150 }]).direction, "up");
  assert.equal(trendOf([{ net: 100 }, { net: 100 }, { net: 150 }, { net: 150 }]).change, 50);
  assert.equal(trendOf([{ net: 200 }, { net: 50 }]).direction, "down");
  assert.equal(trendOf([{ net: 100 }, { net: 102 }]).direction, "flat");
  assert.equal(trendOf([{ net: 100 }]).direction, "flat", "un solo período");
});

test("asistencia histórica", () => {
  assert.deepEqual(attendanceRate({ completed: 0, noShow: 0, cancelled: 0 }), { rate: 1, sample: 0, enough: false, hasHistory: false });
  const a = attendanceRate({ completed: 16, noShow: 2, cancelled: 2 });
  assert.equal(a.rate, 0.8);
  assert.ok(a.enough && a.hasHistory);
  assert.equal(attendanceRate({ completed: 3, noShow: 1, cancelled: 0 }).enough, false);
});

test("proyección: citas × asistencia, más por cobrar y menos por pagar", () => {
  const p = projectFlow({
    today: "2026-12-06",
    appointments: [
      { date: "2026-12-06", amount: 30000 },
      { date: "2026-12-10", amount: 20000 },
      { date: "2026-12-12", amount: null }, // sin precio: ticket promedio
      { date: "2027-01-20", amount: 50000 }, // fuera del horizonte
    ],
    fallbackPrice: 10000,
    attendance: attendanceRate({ completed: 16, noShow: 2, cancelled: 2 }),
    receivables: [
      { dueDate: "2026-12-20", amount: 40000 },
      { dueDate: "2026-11-01", amount: 5000 }, // vencida: hoy
      { dueDate: null, amount: 7000 }, // sin fecha: al final
      { dueDate: "2027-03-01", amount: 99999 }, // fuera
    ],
    payables: [
      { dueDate: "2026-12-15", amount: 12000 },
      { dueDate: null, amount: 3000 }, // sin fecha: hoy
      { dueDate: "2027-02-01", amount: 88888 }, // fuera
    ],
  });
  assert.equal(p.days.length, 30);
  assert.equal(p.to, "2027-01-04");
  assert.equal(p.totals.appointments, Math.round(30000 * 0.8) + Math.round(20000 * 0.8) + Math.round(10000 * 0.8));
  assert.equal(p.totals.receivables, 52000);
  assert.equal(p.totals.payables, 15000);
  assert.equal(p.totals.net, 48000 + 52000 - 15000);
  assert.equal(p.totals.closing, p.totals.net, "sin saldo inicial");
  const day = (d: string) => p.days.find((x) => x.date === d)!;
  assert.deepEqual([day("2026-12-06").appointments, day("2026-12-06").receivables, day("2026-12-06").payables], [24000, 5000, 3000]);
  assert.equal(day("2027-01-04").receivables, 7000);
  assert.equal(p.days.at(-1)!.cumulative, p.totals.closing);
  assert.deepEqual(p.counts, { appointments: 3, withoutPrice: 1, receivablesOutside: 1, payablesOutside: 1 });
  assert.ok(p.notices.some((n) => /ticket promedio/.test(n)));
});

test("proyección: sede sin historial ni movimientos avisa", () => {
  const p = projectFlow({
    today: "2026-12-06",
    appointments: [],
    fallbackPrice: null,
    attendance: attendanceRate({ completed: 0, noShow: 0, cancelled: 0 }),
    receivables: [],
    payables: [],
  });
  assert.equal(p.totals.net, 0);
  assert.ok(p.notices.some((n) => /no tiene citas pasadas/.test(n)));
  assert.ok(p.notices.some((n) => /No hay citas, cobros ni pagos/.test(n)));
  const sinPrecio = projectFlow({
    today: "2026-12-06",
    appointments: [{ date: "2026-12-07", amount: null }],
    fallbackPrice: null,
    attendance: attendanceRate({ completed: 5, noShow: 0, cancelled: 0 }),
    receivables: [],
    payables: [],
  });
  assert.equal(sinPrecio.totals.appointments, 0);
  assert.ok(sinPrecio.notices.some((n) => /no se proyectan/.test(n)));
  assert.ok(sinPrecio.notices.some((n) => /pocas citas pasadas/.test(n)));
});

// ---------- Integración ----------

const CENTRO = "seed_cm_clinic_centro";
const tag = `zzflujo${Date.now().toString(36)}`;
type Sess = { userId: string; clinicId: string; role: string; permissions: string[] };
let admin: Sess;
let sec: Sess;
let registerId = "";
let dbOk = false;

before(async () => {
  dbOk = await prisma.expense
    .count()
    .then(() => true)
    .catch(() => false);
  if (!dbOk) return;
  const mk = async (email: string, role: "ADMIN" | "SECRETARY", permissions: string[]) => {
    const u = await prisma.user.create({
      data: {
        email,
        role,
        permissions,
        status: "ACTIVE",
        passwordHash: await hashPassword("x-Clave-1"),
        clinicMemberships: { create: { clinicId: CENTRO, status: "ACTIVE" } },
      },
    });
    return { userId: u.id, clinicId: CENTRO, role, permissions };
  };
  admin = await mk(`${tag}.admin@medigest.test`, "ADMIN", []);
  sec = await mk(`${tag}.sec@medigest.test`, "SECRETARY", ["AGENDA", "CAJA"]);
  registerId = (await prisma.cashRegister.create({ data: { clinicId: CENTRO, name: `Caja ${tag}` } })).id;
});

after(async () => {
  if (dbOk && admin) {
    const users = [admin.userId, sec.userId];
    const sales = await prisma.sale.findMany({ where: { createdById: { in: users } }, select: { id: true } });
    const ids = sales.map((s) => s.id);
    await prisma.refund.deleteMany({ where: { saleId: { in: ids } } });
    await prisma.sale.deleteMany({ where: { id: { in: ids } } });
    await prisma.expense.deleteMany({ where: { createdById: { in: users } } });
    await prisma.cashEntry.deleteMany({ where: { shift: { registerId } } });
    await prisma.cashShift.deleteMany({ where: { registerId } });
    await prisma.cashRegister.deleteMany({ where: { id: registerId } });
    await prisma.internalAlert.deleteMany({ where: { createdById: { in: users } } });
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: users } }, { author: { in: users } }] } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  }
  await prisma.$disconnect();
});

test("integración: cobro, devolución, ingreso y egreso mueven el flujo de hoy", async (t) => {
  if (!dbOk) return t.skip("sin base de datos o sin la migración aplicada");
  const F = await import("../src/server/cashflow/CashFlowService");
  const Cash = await import("../src/server/cash/CashService");
  const today = chileDateString(new Date());

  await assert.rejects(() => F.getCashFlow(sec, { from: today, to: today, granularity: "day" }), /Acceso denegado/);
  await assert.rejects(() => F.getCashFlow(admin, { from: "2024-01-01", to: today, granularity: "day" }), /hasta 400 días/);

  const prev = await F.getCashFlow(admin, { from: today, to: today, granularity: "day" });
  const { id: shiftId } = await Cash.openShift(admin, { registerId, openingAmount: 50000 });
  const sale = await Cash.createSale(admin, { items: [{ description: `${tag} certificado`, unitPrice: 30000 }] });
  await Cash.addPayments(admin, { saleId: sale.id, shiftId, payments: [{ method: "DEBIT", amount: 30000 }] });
  await Cash.refundSale(admin, { saleId: sale.id, amount: 4000, method: "CASH", reason: "prueba", shiftId });
  await Cash.addEntry(admin, { type: "INCOME", amount: 6000, method: "CASH", description: `${tag} venta de insumo`, shiftId });
  await Cash.addEntry(admin, { type: "EXPENSE", amount: 9000, method: "CASH", description: `${tag} aseo`, shiftId });
  await Cash.addEntry(admin, { type: "WITHDRAWAL", amount: 1000, method: "CASH", description: `${tag} retiro`, shiftId });
  const next = await F.getCashFlow(admin, { from: today, to: today, granularity: "day" });

  assert.equal(next.totals.income - prev.totals.income, 30000 - 4000 + 6000, "cobro menos devolución, más el ingreso suelto");
  assert.equal(next.totals.outflow - prev.totals.outflow, 9000, "solo el gasto; el retiro no cuenta");
  assert.equal(next.buckets.length, 1);
  assert.equal(next.hasData, true);
  const src = (r: typeof next, s: string) => r.bySource.find((x) => x.source === s)?.total ?? 0;
  assert.equal(src(next, "devolucion") - src(prev, "devolucion"), 4000);
  assert.equal(src(next, "gasto") - src(prev, "gasto"), 9000);

  // F-033: un pago en línea aprobado que no se pudo aplicar a una venta entra igual (neto de lo devuelto).
  const online = await prisma.payment.create({
    data: { clinicId: admin.clinicId, provider: "MERCADOPAGO", amount: 7000, refundedAmount: 2000, status: "PARTIALLY_REFUNDED", approvedAt: new Date(), salePaymentId: "unapplied", idempotencyKey: `${tag}-online` },
  });
  try {
    const withOnline = await F.getCashFlow(admin, { from: today, to: today, granularity: "day" });
    assert.equal(src(withOnline, "en_linea") - src(next, "en_linea"), 5000);
    assert.equal(withOnline.totals.income - next.totals.income, 5000);
  } finally {
    await prisma.payment.delete({ where: { id: online.id } });
  }

  const proj = await F.getProjection(admin);
  assert.equal(proj.days.length, 30);
  assert.equal(proj.from, today);
  assert.ok(proj.attendance.rate > 0 && proj.attendance.rate <= 1);
});
