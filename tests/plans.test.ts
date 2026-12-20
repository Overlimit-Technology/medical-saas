// PS03: planes. Unitarias del catálogo (matriz publicada: 65 funcionalidades, 43/57/65 incluidas), del cálculo de
// lo permitido (adicionales, excepciones, «grandfathered», prueba, módulos de IA) y de los topes; contra la base:
// una sede de prueba en Basic llega al tope de boxes, no puede usar lista de espera y una excepción lo cambia.
// Borra la sede de prueba al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { AI_MODULES, FEATURES, PLANS, PLAN_KEYS, lowestPlanWith, planKeyFromName } from "../src/lib/plans/catalog";
import { checkLimit, computeEntitlements, extraProfessionalsNeeded, hasFeature, type SubscriptionInput } from "../src/lib/plans/entitlements";

const GB = 1024 ** 3;
const base = (over: Partial<SubscriptionInput> = {}): SubscriptionInput => ({
  planKey: "basic",
  grandfathered: false,
  extraProfessionals: 0,
  extraSites: 0,
  aiModules: {},
  overrides: {},
  billingStatus: "ACTIVE",
  trialEndsAt: null,
  storageLimitBytes: null,
  ...over,
});

test("catálogo: la matriz publicada", () => {
  assert.equal(FEATURES.length, 65);
  assert.equal(new Set(FEATURES.map((f) => f.key)).size, 65, "claves únicas");
  const count = (p: "basic" | "pro" | "enterprise") => FEATURES.filter((f) => f[p] !== false).length;
  assert.equal(count("basic"), 43);
  assert.equal(count("pro"), 57);
  assert.equal(count("enterprise"), 65);
  // Un plan superior nunca pierde algo del inferior.
  for (const f of FEATURES) {
    if (f.basic !== false) assert.notEqual(f.pro, false, f.key);
    if (f.pro !== false) assert.notEqual(f.enterprise, false, f.key);
  }
  assert.equal(PLANS.basic.limits.boxes, 5);
  assert.equal(PLANS.basic.limits.professionalsMax, 20);
  assert.equal(PLANS.pro.limits.sites, 2);
  assert.equal(PLANS.enterprise.limits.storageBytes, 1024 * GB);
  assert.equal(lowestPlanWith("waitlist"), "pro");
  assert.equal(lowestPlanWith("patient_portal"), "enterprise");
  assert.equal(lowestPlanWith("agenda"), "basic");
  assert.deepEqual(AI_MODULES.controller.plans, ["enterprise"]);
  assert.equal(planKeyFromName("Plan Enterprise"), "enterprise");
  assert.equal(planKeyFromName("pro anual"), "pro");
  assert.equal(planKeyFromName("Profesional"), null);
  assert.equal(PLAN_KEYS.length, 3);
});

test("lo permitido: plan, adicionales y excepciones", () => {
  const basic = computeEntitlements(base());
  assert.equal(basic.limits.boxes, 5);
  assert.equal(hasFeature(basic, "waitlist"), false);
  assert.equal(basic.features.online_booking, "1 link con la marca Zensya");
  assert.equal(basic.limits.storageBytes, 10 * GB);

  const pro = computeEntitlements(base({ planKey: "pro", extraSites: 2, extraProfessionals: 3 }));
  assert.equal(pro.limits.sites, 4);
  assert.equal(pro.limits.professionalsIncluded, 18);
  assert.equal(pro.limits.boxes, null);
  assert.equal(hasFeature(pro, "waitlist"), true);
  assert.equal(hasFeature(pro, "patient_portal"), false);

  const ex = computeEntitlements(
    base({ overrides: { limits: { boxes: 8, supportUsers: null }, features: { patient_portal: true, agenda: false, inventada: true } } }),
  );
  assert.equal(ex.limits.boxes, 8);
  assert.equal(ex.limits.supportUsers, null);
  assert.equal(hasFeature(ex, "patient_portal"), true);
  assert.equal(hasFeature(ex, "agenda"), false);
  assert.equal("inventada" in ex.features, false);

  // Tope propio de almacenamiento (PS04) y excepción del super-admin.
  assert.equal(computeEntitlements(base({ storageLimitBytes: 50 * GB })).limits.storageBytes, 50 * GB);
  assert.equal(computeEntitlements(base({ overrides: { limits: { storageBytes: 0 } } })).limits.storageBytes, 10 * GB);
});

test("sede anterior a los planes: conserva todo", () => {
  const g = computeEntitlements(base({ planKey: "basic", grandfathered: true, legacyClinicalAi: true }));
  assert.equal(g.planName, "Basic");
  assert.equal(g.grandfathered, true);
  assert.equal(g.limits.boxes, null);
  assert.equal(hasFeature(g, "patient_portal"), true);
  assert.equal(g.aiModules.notes.active, true);
  // Los módulos sin función (Agente IA del CRM, Contralor, Reportes, Contact Center, Resumen) no se activan ni por excepción.
  assert.equal(g.aiModules.crm_agent.available, false);
  assert.equal(g.aiModules.controller.available, false);
  assert.equal(g.aiModules.controller.active, false);
  assert.equal(g.aiModules.summary.active, false);
});

test("módulos de IA y prueba", () => {
  const b = computeEntitlements(base({ aiModules: { notes: 4, crm_agent: 1 } }));
  assert.equal(b.aiModules.notes.active, true);
  assert.equal(b.aiModules.notes.quantity, 4);
  assert.equal(b.aiModules.summary.trial, "5 resúmenes al mes");
  assert.equal(b.aiModules.crm_agent.available, false, "el agente del CRM no se vende en Basic");
  assert.equal(b.aiModules.crm_agent.active, false);
  const now = new Date("2026-12-05T12:00:00Z");
  const t = computeEntitlements(base({ billingStatus: "TRIAL", trialEndsAt: new Date("2026-12-08T12:00:00Z") }), now);
  assert.deepEqual([t.trial.active, t.trial.daysLeft], [true, 3]);
  const expired = computeEntitlements(base({ billingStatus: "TRIAL", trialEndsAt: new Date("2026-12-01T12:00:00Z") }), now);
  assert.equal(expired.trial.active, false);
});

test("topes: bloquea al llegar y conserva lo que sobra al bajar de plan", () => {
  const e = computeEntitlements(base());
  assert.equal(checkLimit(e, "boxes", 4).ok, true);
  const full = checkLimit(e, "boxes", 5);
  assert.equal(full.ok, false);
  assert.match(full.message!, /hasta 5 boxes \(tienes 5\)/);
  const over = checkLimit(e, "boxes", 9);
  assert.deepEqual([over.ok, over.over], [false, true]);
  assert.equal(checkLimit(e, "supportUsers", 2, 2).ok, false, "dos a la vez pasan el tope de 3");
  assert.equal(checkLimit(computeEntitlements(base({ planKey: "pro" })), "boxes", 500).ok, true);
  assert.equal(extraProfessionalsNeeded(e, 9), 2);
  assert.equal(extraProfessionalsNeeded(computeEntitlements(base({ extraProfessionals: 2 })), 9), 0);
});

let dbOk = false;
let clinicId: string | null = null;

before(async () => {
  dbOk = await prisma.clinicSubscription
    .count()
    .then(() => true)
    .catch(() => false);
  if (!dbOk) return;
  const c = await prisma.clinic.create({ data: { name: `zz Prueba planes ${Date.now()}`, city: "Prueba", billingStatus: "ACTIVE", planName: "Basic" } });
  clinicId = c.id;
  await prisma.clinicSubscription.create({ data: { clinicId, planKey: "basic" } });
});

after(async () => {
  if (dbOk && clinicId) {
    await prisma.resource.deleteMany({ where: { clinicId } }).catch(() => undefined);
    await prisma.clinic.delete({ where: { id: clinicId } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

test("integración: tope de boxes, funcionalidad fuera del plan y excepción", async (t) => {
  if (!dbOk || !clinicId) return t.skip("sin base de datos o sin la migración aplicada");
  const { BoxesService } = await import("../src/server/boxes/BoxesService");
  const { getEntitlements, invalidateEntitlements, requireFeature, PlanLimitError } = await import("../src/server/plans/EntitlementsService");
  for (let i = 1; i <= 5; i++) await BoxesService.create(clinicId, `Box ${i}`);
  await assert.rejects(
    () => BoxesService.create(clinicId!, "Box 6"),
    (e: unknown) => e instanceof PlanLimitError && e.status === 409 && /hasta 5 boxes/.test(e.message),
  );
  assert.equal(await prisma.box.count({ where: { clinicId } }), 5, "no se creó el sexto");
  await assert.rejects(
    () => requireFeature(clinicId!, "waitlist"),
    (e: unknown) => e instanceof PlanLimitError && e.status === 403 && /desde el plan Pro/.test(e.message),
  );

  // Excepción del super-admin: 6 boxes y lista de espera.
  await prisma.clinicSubscription.update({ where: { clinicId }, data: { overrides: { limits: { boxes: 6 }, features: { waitlist: true } } } });
  invalidateEntitlements(clinicId);
  await BoxesService.create(clinicId, "Box 6");
  await requireFeature(clinicId, "waitlist");
  assert.equal((await getEntitlements(clinicId)).limits.boxes, 6);

  // Bajar el tope deja los boxes que hay (no se borra nada) pero no deja crear más.
  await prisma.clinicSubscription.update({ where: { clinicId }, data: { overrides: {} } });
  invalidateEntitlements(clinicId);
  await assert.rejects(() => BoxesService.create(clinicId!, "Box 7"), PlanLimitError);
  assert.equal(await prisma.box.count({ where: { clinicId, isActive: true } }), 6);
});
