/**
 * PS03 · Lo que una sede tiene permitido según su plan, sus adicionales y las excepciones del super-admin. Sin base
 * de datos: recibe la suscripción y devuelve límites, funcionalidades y módulos de IA. Lo usan el servidor
 * (`requireFeature`, topes al crear) y la interfaz (`useFeature`, página de Plan).
 */
import { AI_MODULES, AI_MODULE_KEYS, FEATURES, PLANS, type AiModuleKey, type PlanKey, type PlanLimits } from "./catalog";

export type LimitKey = keyof PlanLimits;

export type SubscriptionInput = {
  planKey: PlanKey;
  /** Sede anterior a los planes: conserva todo lo que tenía (Total, antes Enterprise) hasta que el equipo decida. */
  grandfathered: boolean;
  extraProfessionals: number;
  extraSites: number;
  /** Módulos de IA contratados: clave → cantidad (profesionales, sedes o 1 por centro). */
  aiModules: Partial<Record<AiModuleKey, number>>;
  /** Excepciones del super-admin: límites (`null` = ilimitado) y funcionalidades activadas o quitadas. */
  overrides: { limits?: Partial<Record<LimitKey, number | null>>; features?: Record<string, boolean> };
  billingStatus: "TRIAL" | "ACTIVE" | "PAST_DUE" | "CANCELED";
  trialEndsAt: Date | null;
  /** PS04: tope de almacenamiento propio de la sede, si lo tiene. */
  storageLimitBytes: number | null;
  /** IA en la ficha habilitada por Zensya antes de los planes (equivale a Notas y Resumen). */
  legacyClinicalAi?: boolean;
};

export type Entitlements = {
  planKey: PlanKey;
  planName: string;
  grandfathered: boolean;
  status: SubscriptionInput["billingStatus"];
  trial: { active: boolean; endsAt: string | null; daysLeft: number | null };
  limits: PlanLimits;
  /** Por funcionalidad: `false` no incluida; `true` o el alcance en texto si está incluida. */
  features: Record<string, boolean | string>;
  aiModules: Record<AiModuleKey, { active: boolean; quantity: number; trial: string | null; available: boolean }>;
  extras: { professionals: number; sites: number };
};

const DAY = 86_400_000;
const add = (base: number | null, extra: number) => (base === null ? null : base + Math.max(0, extra));

export function computeEntitlements(sub: SubscriptionInput, now = new Date()): Entitlements {
  // La sede antigua queda con lo de Total para no perder nada; el nombre de su plan se mantiene.
  const base = sub.grandfathered ? PLANS.total : PLANS[sub.planKey];
  const limits: PlanLimits = {
    ...base.limits,
    professionalsIncluded: add(base.limits.professionalsIncluded, sub.extraProfessionals),
    // Los profesionales extra se cobran: el máximo existe en Esencial (5) y Consulta (20).
    professionalsMax: base.limits.professionalsMax,
    sites: add(base.limits.sites, sub.extraSites),
  };
  if (sub.storageLimitBytes && sub.storageLimitBytes > 0) limits.storageBytes = sub.storageLimitBytes;
  for (const [k, v] of Object.entries(sub.overrides.limits ?? {}) as Array<[LimitKey, number | null]>) {
    if (!(k in limits)) continue;
    if (k === "storageBytes") {
      if (typeof v === "number" && v > 0) limits.storageBytes = v;
    } else if (v === null || (typeof v === "number" && v >= 0)) {
      limits[k] = v;
    }
  }

  const planForFeatures: PlanKey = sub.grandfathered ? "total" : sub.planKey;
  const features: Record<string, boolean | string> = {};
  for (const row of FEATURES) features[row.key] = row[planForFeatures];
  for (const [k, v] of Object.entries(sub.overrides.features ?? {})) {
    if (!(k in features)) continue;
    // Activar por excepción usa el alcance del plan más alto; quitar deja la funcionalidad fuera.
    features[k] = v ? (features[k] === false ? FEATURES.find((f) => f.key === k)!.total : features[k]) : false;
  }

  const aiModules = {} as Entitlements["aiModules"];
  for (const key of AI_MODULE_KEYS) {
    const def = AI_MODULES[key];
    const available = !def.soon && (sub.grandfathered || def.plans.includes(sub.planKey));
    const legacy = Boolean(sub.legacyClinicalAi) && (key === "notes" || key === "summary");
    const quantity = Math.max(0, Math.floor(sub.aiModules[key] ?? 0));
    aiModules[key] = {
      active: available && (quantity > 0 || legacy),
      quantity: legacy && quantity === 0 ? 1 : quantity,
      trial: !sub.grandfathered && (sub.planKey === "esencial" || sub.planKey === "consulta") && quantity === 0 ? def.entryTrial : null,
      available,
    };
  }

  const trialActive = sub.billingStatus === "TRIAL" && Boolean(sub.trialEndsAt) && sub.trialEndsAt!.getTime() > now.getTime();
  return {
    planKey: sub.planKey,
    planName: PLANS[sub.planKey].name,
    grandfathered: sub.grandfathered,
    status: sub.billingStatus,
    trial: {
      active: trialActive,
      endsAt: sub.trialEndsAt ? sub.trialEndsAt.toISOString() : null,
      daysLeft: trialActive ? Math.ceil((sub.trialEndsAt!.getTime() - now.getTime()) / DAY) : null,
    },
    limits,
    features,
    aiModules,
    extras: { professionals: Math.max(0, sub.extraProfessionals), sites: Math.max(0, sub.extraSites) },
  };
}

export const hasFeature = (e: Pick<Entitlements, "features">, key: string) => e.features[key] !== undefined && e.features[key] !== false;

export const LIMIT_LABEL: Record<LimitKey, { one: string; many: string }> = {
  professionalsIncluded: { one: "profesional incluido", many: "profesionales incluidos" },
  professionalsMax: { one: "profesional", many: "profesionales" },
  supportUsers: { one: "usuario de apoyo", many: "usuarios de apoyo" },
  sites: { one: "sede", many: "sedes" },
  boxes: { one: "box", many: "boxes" },
  receiptsPerMonth: { one: "boleta al mes", many: "boletas al mes" },
  storageBytes: { one: "byte", many: "bytes" },
};

export type LimitCheck = { ok: boolean; limit: number | null; used: number; over: boolean; message: string | null };

/**
 * ¿Se puede agregar `adding` más de un recurso? Si la sede ya está sobre el tope (bajó de plan), lo que tiene se
 * conserva y no se borra nada, pero no se puede agregar más.
 */
export function checkLimit(e: Entitlements, key: Exclude<LimitKey, "storageBytes" | "professionalsIncluded">, used: number, adding = 1): LimitCheck {
  const limit = e.limits[key];
  if (limit === null) return { ok: true, limit, used, over: false, message: null };
  const over = used > limit;
  const ok = used + adding <= limit;
  const label = LIMIT_LABEL[key];
  return {
    ok,
    limit,
    used,
    over,
    message: ok
      ? null
      : e.planKey === "esencial" && key === "professionalsMax" && !e.grandfathered
        ? `El plan Esencial permite hasta ${limit} profesionales (tienes ${used}). Pásate a Consulta para sumar más.`
        : `Tu plan ${e.planName} permite hasta ${limit} ${limit === 1 ? label.one : label.many} (tienes ${used}). Para agregar más, revisa tu plan en Configuración › Plan.`,
  };
}

/** Profesionales por sobre los incluidos: se cobran como adicionales (aviso, no bloqueo). */
export function extraProfessionalsNeeded(e: Entitlements, activeProfessionals: number) {
  const included = e.limits.professionalsIncluded;
  return included === null ? 0 : Math.max(0, activeProfessionals - included);
}
