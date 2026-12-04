// Gestión de sucursales: reglas de comparación, permisos de la ruta y lectura contra la base.
// Ejecutar: npm run test:sucursales   (la última prueba lee la base de DATABASE_URL; se salta si no responde)
import assert from "node:assert/strict";
import test from "node:test";
import { alertsOf, changePct, leadersOf, totalsOf, type BranchKpis, type BranchRow } from "../src/lib/sucursales/compare";
import { canAccessRoute, type AccessContext } from "../src/lib/navigation";

const k = (over: Partial<BranchKpis> = {}): BranchKpis => ({
  income: 1_000_000, expense: 0, net: 1_000_000, completed: 100, noShow: 10, cancelled: 5, noShowRate: 9, occupancy: 70, newPatients: 20, ...over,
});
const row = (id: string, kpis: Partial<BranchKpis> = {}, prev: Partial<BranchKpis> = {}): BranchRow => ({ clinicId: id, name: `Sede ${id}`, kpis: k(kpis), prev: k(prev) });

test("totales: suma montos y atenciones; la inasistencia se recalcula y la ocupación se promedia", () => {
  const t = totalsOf([k({ completed: 90, noShow: 10, occupancy: 80 }), k({ completed: 10, noShow: 10, occupancy: null })]);
  assert.equal(t.completed, 100);
  assert.equal(t.noShow, 20);
  assert.equal(t.noShowRate, 17, "20 de 120, no el promedio de las tasas");
  assert.equal(t.occupancy, 80, "la sede sin boxes no baja el promedio");
  assert.equal(t.net, 2_000_000);
  assert.equal(totalsOf([]).noShowRate, null);
});

test("la mejor sede por indicador; en inasistencia gana la más baja; con empate no hay mejor", () => {
  const rows = [row("a", { net: 3, noShowRate: 20, completed: 5 }), row("b", { net: 2, noShowRate: 5, completed: 5 })];
  const l = leadersOf(rows);
  assert.equal(l.net, "a");
  assert.equal(l.noShowRate, "b");
  assert.equal(l.completed, undefined, "empate");
  assert.deepEqual(leadersOf([row("solo")]), {}, "con una sede no se compara");
});

test("cambio porcentual: sin base anterior no se inventa", () => {
  assert.equal(changePct(120, 100), 20);
  assert.equal(changePct(80, 100), -20);
  assert.equal(changePct(50, 0), null);
  assert.equal(changePct(null, 10), null);
});

test("avisos: caída de ingresos, inasistencia alta, ocupación baja y sede sin atenciones", () => {
  const rows = [
    row("a", { net: 500_000 }, { net: 1_000_000 }),
    row("b", { completed: 20, noShow: 10, noShowRate: 33 }),
    row("c", { occupancy: 30 }),
    row("d", { completed: 0, noShow: 0, noShowRate: null }, { completed: 40 }),
  ];
  const alerts = alertsOf(rows);
  const of = (id: string) => alerts.filter((a) => a.clinicId === id).map((a) => a.text);
  assert.match(of("a").join(), /bajaron 50 %/);
  assert.equal(alerts.find((a) => a.clinicId === "a")?.tone, "danger");
  assert.match(of("b").join(), /Inasistencia de 33 %/);
  assert.match(of("c").join(), /Ocupación de boxes de 30 %/);
  assert.match(of("d").join(), /No registró atenciones/);
  assert.equal(alertsOf([row("x"), row("y")]).length, 0, "dos sedes parejas no generan avisos");
});

test("inasistencia alta no avisa con pocas citas", () => {
  const alerts = alertsOf([row("a", { completed: 3, noShow: 3, noShowRate: 50 }), row("b", { completed: 100, noShow: 5, noShowRate: 5 })]);
  assert.equal(alerts.filter((a) => /Inasistencia/.test(a.text)).length, 0);
});

test("solo el Administrador abre Sucursales", () => {
  const base = { permissions: ["AGENDA", "PATIENTS", "REPORTES", "USERS"], isSuperAdmin: false } as unknown as AccessContext;
  assert.equal(canAccessRoute("/sucursales", { ...base, role: "ADMIN" } as AccessContext), true);
  assert.equal(canAccessRoute("/sucursales", { ...base, role: "SECRETARY" } as AccessContext), false);
  assert.equal(canAccessRoute("/sucursales", { ...base, role: "DOCTOR" } as AccessContext), false);
});

test("contra la base: un administrador con dos sedes ve ambas y nada más", async (t) => {
  const { prisma } = await import("../src/lib/prisma");
  const { getSucursales } = await import("../src/server/sucursales/SucursalesService");
  const admin = await prisma.user
    .findFirst({
      where: { role: "ADMIN", isSuperAdmin: false, status: "ACTIVE", clinicMemberships: { some: { status: "ACTIVE" } } },
      select: { id: true, clinicMemberships: { where: { status: "ACTIVE", clinic: { isActive: true } }, select: { clinicId: true } } },
      orderBy: { clinicMemberships: { _count: "desc" } },
    })
    .catch(() => null);
  if (!admin || admin.clinicMemberships.length === 0) {
    t.skip("sin base o sin administradores");
    return;
  }
  const mine = admin.clinicMemberships.map((m) => m.clinicId).sort();
  const data = await getSucursales(admin.id, mine[0], "mes");
  assert.deepEqual(data.rows.map((r) => r.clinicId).sort(), mine, "solo las sedes con acceso activo");
  assert.equal(data.cards.filter((c) => c.active).length, 1);
  assert.equal(data.cards.find((c) => c.active)?.clinicId, mine[0]);
  for (const p of data.team) {
    assert.ok(p.clinicIds.every((id) => mine.includes(id)), "el equipo no trae sedes ajenas");
    assert.deepEqual(Object.keys(p).sort(), ["clinicIds", "name", "role", "userId"], "del equipo solo nombre y cargo");
  }
  assert.equal(data.totals.completed, data.rows.reduce((s, r) => s + r.kpis.completed, 0));
  await prisma.$disconnect();
});
