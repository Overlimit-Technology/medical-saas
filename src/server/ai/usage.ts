import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { chileDateString, chileLocalToDate } from "@/lib/chileTime";
import type { AiPrices } from "./cost";
import { evaluateQuota, type AiQuotaRuleValue, type QuotaEvaluation } from "./quota";
import type { AiTokenUsage } from "./types";

// Registro de tokens por llamada a IA y politica de cuota de cada clinica.
// recordAiUsage NUNCA lanza: medir no debe romper la funcion de IA.

export { estimateCostUsd, type AiPrices } from "./cost";

export type AiUsageRow = {
  clinicId: string | null;
  userId?: string | null;
  feature: string;
  provider: string;
  model: string;
  usage?: AiTokenUsage;
  simulated: boolean;
  success: boolean;
  blocked?: boolean;
  estimatedCostUsd?: number | null;
};


export type PlatformAiSettings = AiPrices & { defaultRule: AiQuotaRuleValue; warnThresholdPct: number };

export type ClinicAiPolicy = {
  clinicId: string;
  quota: number | null;
  rule: AiQuotaRuleValue;
  ruleIsDefault: boolean;
  paused: boolean;
  overrideQuota: number | null;
  usedTokens: number;
  warnThresholdPct: number;
  prices: AiPrices;
  evaluation: QuotaEvaluation;
};

// Cache en memoria POR INSTANCIA. En Vercel (varias instancias) invalidateClinicAiPolicy solo limpia la instancia que
// atendio el cambio: en las demas, pausar/reanudar la IA o cambiar la cuota se aplica al vencer el TTL. Por eso es corto
// y la API lo informa (AI_POLICY_PROPAGATION_NOTICE).
const CLINIC_TTL_MS = 15_000;
const SETTINGS_TTL_MS = 15_000;
export const AI_POLICY_PROPAGATION_SECONDS = Math.ceil(Math.max(CLINIC_TTL_MS, SETTINGS_TTL_MS) / 1000);
export const AI_POLICY_PROPAGATION_NOTICE = `El cambio puede tardar hasta ${AI_POLICY_PROPAGATION_SECONDS} segundos en aplicarse en todos los servidores.`;

const clinicCache = new Map<string, { at: number; policy: ClinicAiPolicy }>();
let settingsCache: { at: number; value: PlatformAiSettings } | null = null;

export const DEFAULT_PLATFORM_AI_SETTINGS: PlatformAiSettings = {
  inputUsdPerMillion: null,
  outputUsdPerMillion: null,
  defaultRule: "AVISAR",
  warnThresholdPct: 80,
};

/** Inicio del mes calendario en hora de Chile y del mes siguiente (reinicio de cuota). */
export function chileMonthBounds(now: Date): { start: Date; next: Date; month: string } {
  const month = chileDateString(now).slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const nextMonth = m === 12 ? `${y + 1}-01` : `${y}-${`${m + 1}`.padStart(2, "0")}`;
  return { start: chileLocalToDate(`${month}-01`, "00:00"), next: chileLocalToDate(`${nextMonth}-01`, "00:00"), month };
}

export async function getPlatformAiSettings(options: { fresh?: boolean } = {}): Promise<PlatformAiSettings> {
  const now = Date.now();
  if (!options.fresh && settingsCache && now - settingsCache.at < SETTINGS_TTL_MS) return settingsCache.value;
  const row = await prisma.platformSettings.findUnique({ where: { id: "default" } });
  const value: PlatformAiSettings = row
    ? {
        inputUsdPerMillion: row.aiInputUsdPerMillion === null ? null : Number(row.aiInputUsdPerMillion),
        outputUsdPerMillion: row.aiOutputUsdPerMillion === null ? null : Number(row.aiOutputUsdPerMillion),
        defaultRule: row.aiDefaultQuotaRule,
        warnThresholdPct: row.aiWarnThresholdPct,
      }
    : DEFAULT_PLATFORM_AI_SETTINGS;
  settingsCache = { at: now, value };
  return value;
}

/** Tokens reales (no simulados) de una clinica desde una fecha. */
export async function clinicTokensSince(clinicId: string, since: Date): Promise<number> {
  const agg = await prisma.aiUsageLog.aggregate({
    where: { clinicId, simulated: false, createdAt: { gte: since } },
    _sum: { totalTokens: true },
  });
  return agg._sum.totalTokens ?? 0;
}

export async function getClinicAiPolicy(clinicId: string, now = new Date(), options: { fresh?: boolean } = {}): Promise<ClinicAiPolicy | null> {
  const cached = clinicCache.get(clinicId);
  if (!options.fresh && cached && now.getTime() - cached.at < CLINIC_TTL_MS && cached.at <= now.getTime()) return cached.policy;

  const [clinic, settings] = await Promise.all([
    prisma.clinic.findUnique({
      where: { id: clinicId },
      select: {
        id: true,
        aiTokenQuotaOverride: true,
        aiQuotaRule: true,
        aiPaused: true,
        plan: { select: { aiMonthlyTokenQuota: true } },
      },
    }),
    getPlatformAiSettings(options),
  ]);
  if (!clinic) return null;

  const { start } = chileMonthBounds(now);
  const usedTokens = await clinicTokensSince(clinicId, start);
  const quota = clinic.aiTokenQuotaOverride ?? clinic.plan?.aiMonthlyTokenQuota ?? null;
  const rule = clinic.aiQuotaRule ?? settings.defaultRule;
  const policy: ClinicAiPolicy = {
    clinicId,
    quota,
    rule,
    ruleIsDefault: clinic.aiQuotaRule === null,
    paused: clinic.aiPaused,
    overrideQuota: clinic.aiTokenQuotaOverride,
    usedTokens,
    warnThresholdPct: settings.warnThresholdPct,
    prices: { inputUsdPerMillion: settings.inputUsdPerMillion, outputUsdPerMillion: settings.outputUsdPerMillion },
    evaluation: evaluateQuota({ used: usedTokens, quota, rule, paused: clinic.aiPaused, warnThresholdPct: settings.warnThresholdPct }),
  };
  clinicCache.set(clinicId, { at: now.getTime(), policy });
  return policy;
}

export function invalidateClinicAiPolicy(clinicId?: string) {
  if (clinicId) clinicCache.delete(clinicId);
  else clinicCache.clear();
}

export function invalidatePlatformAiSettings() {
  settingsCache = null;
  clinicCache.clear();
}

/** Guarda una fila de consumo. Nunca lanza (catch + console.error). */
export async function recordAiUsage(row: AiUsageRow): Promise<void> {
  try {
    const usage = row.usage;
    await prisma.aiUsageLog.create({
      data: {
        clinicId: row.clinicId,
        userId: row.userId ?? null,
        feature: row.feature,
        provider: row.provider,
        model: row.model.slice(0, 120),
        promptTokens: usage?.promptTokens ?? 0,
        outputTokens: usage?.outputTokens ?? 0,
        thoughtsTokens: usage?.thoughtsTokens ?? 0,
        totalTokens: usage?.totalTokens ?? 0,
        estimatedCostUsd:
          row.simulated || row.estimatedCostUsd === null || row.estimatedCostUsd === undefined
            ? null
            : new Prisma.Decimal(row.estimatedCostUsd),
        simulated: row.simulated,
        success: row.success,
        blocked: row.blocked ?? false,
        usageMissing: row.success && !row.blocked && !usage,
      },
    });
    // El uso cambio: que la proxima evaluacion de cuota lo vea (aunque sea dentro de los 30 s de cache,
    // se suma en memoria para no pasarse mucho de la cuota).
    if (row.clinicId && usage && !row.simulated) {
      const cached = clinicCache.get(row.clinicId);
      if (cached) {
        const used = cached.policy.usedTokens + usage.totalTokens;
        cached.policy = {
          ...cached.policy,
          usedTokens: used,
          evaluation: evaluateQuota({
            used,
            quota: cached.policy.quota,
            rule: cached.policy.rule,
            paused: cached.policy.paused,
            warnThresholdPct: cached.policy.warnThresholdPct,
          }),
        };
      }
    }
  } catch (error) {
    console.error("[ai-usage] no se pudo registrar el consumo de IA:", error instanceof Error ? error.message : error);
  }
}
