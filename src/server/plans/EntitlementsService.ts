/**
 * PS03 · Lo permitido por sede, en caché por 60 s (el super-admin la limpia al cambiar el plan; en otra instancia
 * del servidor el cambio llega a más tardar en ese tiempo). Los topes se revisan al crear profesionales,
 * usuarios de apoyo y boxes; el de almacenamiento lo revisa PS04 y el de boletas, OP08 cuando exista.
 */
import { prisma } from "@/lib/prisma";
import { PLANS, featureRow, lowestPlanWith, normalizePlanKey, planKeyFromName, type AiModuleKey, type PlanKey } from "@/lib/plans/catalog";
import { checkLimit, computeEntitlements, hasFeature, type Entitlements, type SubscriptionInput } from "@/lib/plans/entitlements";
import { limitForClinic } from "@/lib/storage/storageLimits";

export class PlanLimitError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: "PLAN_FEATURE" | "PLAN_LIMIT",
  ) {
    super(message);
    this.name = "PlanLimitError";
  }
}

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; value: Entitlements }>();

const asObject = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function invalidateEntitlements(clinicId?: string) {
  if (clinicId) cache.delete(clinicId);
  else cache.clear();
}

/** Lee la suscripción y arma la entrada del cálculo. Sin fila (sede anterior a PS03), conserva todo. */
export async function loadSubscription(clinicId: string): Promise<SubscriptionInput> {
  const clinic = await prisma.clinic.findUnique({
    where: { id: clinicId },
    select: { planName: true, billingStatus: true, trialEndsAt: true, storageLimitBytes: true, settings: { select: { clinicalAiEnabled: true } } },
  });
  if (!clinic) throw new PlanLimitError("Sede no encontrada.", 404, "PLAN_FEATURE");
  const sub = await prisma.clinicSubscription.findUnique({ where: { clinicId } }).catch(() => null);
  // Lee llaves 2027 y antiguas (basic, pro, enterprise) mientras corre la migración de datos.
  const planKey: PlanKey = normalizePlanKey(sub?.planKey) ?? planKeyFromName(clinic.planName) ?? "total";
  const overrides = asObject(sub?.overrides);
  const ai = asObject(sub?.aiModules);
  return {
    planKey,
    grandfathered: sub ? sub.grandfathered : true,
    extraProfessionals: sub?.extraProfessionals ?? 0,
    extraSites: sub?.extraSites ?? 0,
    aiModules: Object.fromEntries(Object.entries(ai).filter(([, v]) => typeof v === "number")) as Partial<Record<AiModuleKey, number>>,
    overrides: {
      limits: asObject(overrides.limits) as SubscriptionInput["overrides"]["limits"],
      features: asObject(overrides.features) as Record<string, boolean>,
    },
    billingStatus: clinic.billingStatus,
    trialEndsAt: clinic.trialEndsAt,
    // El almacenamiento sigue la regla de PS04 (tope propio o el del nombre del plan).
    storageLimitBytes: limitForClinic({ storageLimitBytes: clinic.storageLimitBytes, planName: clinic.planName }),
    legacyClinicalAi: Boolean(clinic.settings?.clinicalAiEnabled),
  };
}

export async function getEntitlements(clinicId: string): Promise<Entitlements> {
  const hit = cache.get(clinicId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = computeEntitlements(await loadSubscription(clinicId));
  cache.set(clinicId, { at: Date.now(), value });
  return value;
}

/** Corta con 403 si la funcionalidad no está en el plan de la sede. */
export async function requireFeature(clinicId: string, key: string) {
  const e = await getEntitlements(clinicId);
  if (hasFeature(e, key)) return e;
  const row = featureRow(key);
  const plan = lowestPlanWith(key);
  throw new PlanLimitError(
    `${row?.label ?? "Esta función"} está disponible desde el plan ${plan ? PLANS[plan].name : "superior"}. Revisa tu plan en Configuración › Plan.`,
    403,
    "PLAN_FEATURE",
  );
}

/** Uso actual de la sede frente a sus topes. */
export async function planUsage(clinicId: string) {
  const [professionals, supportUsers, boxes] = await Promise.all([
    prisma.clinicMembership.count({ where: { clinicId, status: "ACTIVE", user: { role: "DOCTOR", isSuperAdmin: false, status: { not: "SUSPENDED" } } } }),
    prisma.clinicMembership.count({ where: { clinicId, status: "ACTIVE", user: { role: "SECRETARY", isSuperAdmin: false, status: { not: "SUSPENDED" } } } }),
    prisma.box.count({ where: { clinicId, isActive: true } }),
  ]);
  return { professionals, supportUsers, boxes };
}

type Countable = "professionalsMax" | "supportUsers" | "boxes";

/** Corta con 409 si agregar `adding` pasa el tope del plan. Lo que ya existe sobre el tope no se toca. */
export async function assertCanAdd(clinicId: string, key: Countable, adding = 1) {
  if (adding <= 0) return;
  const [e, usage] = await Promise.all([getEntitlements(clinicId), planUsage(clinicId)]);
  const used = key === "professionalsMax" ? usage.professionals : key === "supportUsers" ? usage.supportUsers : usage.boxes;
  const check = checkLimit(e, key, used, adding);
  if (!check.ok) throw new PlanLimitError(check.message!, 409, "PLAN_LIMIT");
}

/** Tope por rol al sumar a una persona a varias sedes (profesional o usuario de apoyo; administración no cuenta). */
export async function assertCanAddMember(clinicIds: string[], role: string) {
  const key: Countable | null = role === "DOCTOR" ? "professionalsMax" : role === "SECRETARY" ? "supportUsers" : null;
  if (!key) return;
  for (const clinicId of Array.from(new Set(clinicIds))) await assertCanAdd(clinicId, key);
}
