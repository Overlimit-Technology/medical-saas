// PS03 y planes 2027: unitarias del catálogo (matriz publicada: 65 funcionalidades, 43/43/57/65 incluidas en
// Esencial, Consulta, Plus y Total), precios en CLP, lectura de llaves antiguas, cálculo de lo permitido (adicionales,
// excepciones, «grandfathered», prueba, módulos de IA) y topes; contra la base: una sede de prueba en Consulta llega
// al tope de boxes, no puede usar lista de espera y una excepción lo cambia.
// Borra la sede de prueba al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import {
  AI_MODULES,
  FEATURES,
  PLANS,
  PLAN_KEYS,
  WHATSAPP_EXTRA_MESSAGE_CLP,
  lowestPlanWith,
  normalizePlanKey,
  planKeyFromName,
  planPriceLabel,
  type PlanKey,
} from "../src/lib/plans/catalog";
import { checkLimit, computeEntitlements, extraProfessionalsNeeded, hasFeature, type SubscriptionInput } from "../src/lib/plans/entitlements";

const GB = 1024 ** 3;
const base = (over: Partial<SubscriptionInput> = {}): SubscriptionInput => ({
  planKey: "consulta",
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
  const count = (p: PlanKey) => FEATURES.filter((f) => f[p] !== false).length;
  assert.equal(count("esencial"), 43);
  assert.equal(count("consulta"), 43);
  assert.equal(count("plus"), 57);
  assert.equal(count("total"), 65);
  // Un plan superior nunca pierde algo del inferior.
  for (const f of FEATURES) {
    if (f.esencial !== false) assert.notEqual(f.consulta, false, f.key);
    if (f.consulta !== false) assert.notEqual(f.plus, false, f.key);
    if (f.plus !== false) assert.notEqual(f.total, false, f.key);
  }
  assert.equal(PLANS.consulta.limits.boxes, 5);
  assert.equal(PLANS.consulta.limits.professionalsMax, 20);
  assert.equal(PLANS.plus.limits.sites, 2);
  assert.equal(PLANS.total.limits.storageBytes, 1024 * GB);
  assert.equal(lowestPlanWith("waitlist"), "plus");
  assert.equal(lowestPlanWith("patient_portal"), "total");
  assert.equal(lowestPlanWith("agenda"), "esencial");
  assert.deepEqual(AI_MODULES.controller.plans, ["total"]);
  assert.equal(planKeyFromName("Plan Enterprise"), "total");
  assert.equal(planKeyFromName("pro anual"), "plus");
  assert.equal(planKeyFromName("Plan Esencial"), "esencial");
  assert.equal(planKeyFromName("Profesional"), null);
  assert.deepEqual(PLAN_KEYS, ["esencial", "consulta", "plus", "total"]);
});

test("planes 2027: precios en CLP, cupos de WhatsApp y canales", () => {
  assert.deepEqual(
    PLAN_KEYS.map((k) => [PLANS[k].name, PLANS[k].priceClp, PLANS[k].whatsappIncluded, PLANS[k].paidChannelClp]),
    [
      ["Esencial", 10_000, 100, 5_000],
      ["Consulta", 59_000, 300, 5_000],
      ["Plus", 119_000, 1_000, null],
      ["Total", 219_000, 2_000, null],
    ],
  );
  assert.equal(planPriceLabel(PLANS.plus), "$119.000 + IVA");
  assert.equal(planPriceLabel(PLANS.consulta), "$59.000 + IVA (por confirmar)");
  assert.equal(WHATSAPP_EXTRA_MESSAGE_CLP, 35);
  assert.deepEqual([PLANS.esencial.limits.professionalsIncluded, PLANS.esencial.limits.supportUsers, PLANS.esencial.limits.professionalsMax], [1, 1, 5]);
  assert.equal(PLANS.esencial.extraProfessionalClp, 5_000);
  // Ninguna pantalla vuelve a ver precios en dólares.
  assert.equal("priceUsd" in PLANS.plus, false);
});

test("llaves antiguas: se leen como su plan 2027", () => {
  assert.equal(normalizePlanKey("basic"), "consulta");
  assert.equal(normalizePlanKey("pro"), "plus");
  assert.equal(normalizePlanKey("enterprise"), "total");
  assert.equal(normalizePlanKey("plus"), "plus");
  assert.equal(normalizePlanKey(" Total "), "total");
  assert.equal(normalizePlanKey("gold"), null);
  assert.equal(normalizePlanKey(null), null);
});

test("Esencial: más de 5 profesionales no se permite y pide pasarse a Consulta", () => {
  const e = computeEntitlements(base({ planKey: "esencial", extraProfessionals: 3 }));
  assert.equal(e.limits.professionalsIncluded, 4);
  assert.equal(checkLimit(e, "professionalsMax", 4).ok, true);
  const full = checkLimit(e, "professionalsMax", 5);
  assert.equal(full.ok, false);
  assert.match(full.message!, /Pásate a Consulta/);
});

test("lo permitido: plan, adicionales y excepciones", () => {
  const basic = computeEntitlements(base());
  assert.equal(basic.limits.boxes, 5);
  assert.equal(hasFeature(basic, "waitlist"), false);
  assert.equal(basic.features.online_booking, "1 link con la marca Zensya");
  assert.equal(basic.limits.storageBytes, 10 * GB);

  const pro = computeEntitlements(base({ planKey: "plus", extraSites: 2, extraProfessionals: 3 }));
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
  const g = computeEntitlements(base({ planKey: "consulta", grandfathered: true, legacyClinicalAi: true }));
  assert.equal(g.planName, "Consulta");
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
  assert.equal(b.aiModules.crm_agent.available, false, "el agente del CRM no se vende (IA en pausa)");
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
  assert.equal(checkLimit(computeEntitlements(base({ planKey: "plus" })), "boxes", 500).ok, true);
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
  await prisma.clinicSubscription.create({ data: { clinicId, planKey: "consulta" } });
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
    (e: unknown) => e instanceof PlanLimitError && e.status === 403 && /desde el plan Plus/.test(e.message),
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
