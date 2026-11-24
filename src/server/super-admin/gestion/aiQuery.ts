import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { addDaysToDateString, weekdayOf } from "@/lib/chileTime";
import { aiFeatureLabel } from "@/server/ai/featureKeys";
import { evaluateQuota } from "@/server/ai/quota";
import { getPlatformAiSettings, type PlatformAiSettings } from "@/server/ai/usage";
import { isValidPeriod, periodOf, periodStart, shiftPeriod } from "./billingCalc";
import type { AiFeatureUsageDto, AiQuotaDto, AiQuotaRule, AiSettingsDto, AiUsageBoardDto, ClientAiUsageDto } from "./dto";
import { GestionError } from "./errors";

// Agregados del consumo de IA (solo filas reales: simulated = false) y DTO de la cuota de cada cliente.

const num = (v: Prisma.Decimal | number | bigint | null | undefined) => (v === null || v === undefined ? 0 : Number(v));
const round6 = (v: number) => Math.round(v * 1_000_000) / 1_000_000;

export function resolveMonth(month: string | null | undefined, now: Date): string {
  if (!month) return periodOf(now);
  if (!isValidPeriod(month)) throw new GestionError("Mes invalido (usa AAAA-MM).", 400);
  return month;
}

export function monthRange(month: string) {
  return { start: periodStart(month), end: periodStart(shiftPeriod(month, 1)) };
}

export function settingsToDto(s: PlatformAiSettings): AiSettingsDto {
  return {
    inputUsdPerMillion: s.inputUsdPerMillion,
    outputUsdPerMillion: s.outputUsdPerMillion,
    defaultRule: s.defaultRule,
    warnThresholdPct: s.warnThresholdPct,
  };
}

type ClinicAiConfig = {
  aiTokenQuotaOverride: number | null;
  aiQuotaRule: AiQuotaRule | null;
  aiPaused: boolean;
  plan: { aiMonthlyTokenQuota: number | null } | null;
};

/** Cuota efectiva, regla efectiva y nivel para un cliente con su uso del mes. */
export function buildAiQuotaDto(
  clinic: ClinicAiConfig,
  usedTokens: number,
  estimatedCostUsd: number | null,
  settings: PlatformAiSettings,
  month: string
): AiQuotaDto {
  const quota = clinic.aiTokenQuotaOverride ?? clinic.plan?.aiMonthlyTokenQuota ?? null;
  const rule = clinic.aiQuotaRule ?? settings.defaultRule;
  const evaluation = evaluateQuota({ used: usedTokens, quota, rule, paused: clinic.aiPaused, warnThresholdPct: settings.warnThresholdPct });
  return {
    usedTokens,
    quota,
    pct: evaluation.pct,
    rule,
    ruleIsDefault: clinic.aiQuotaRule === null,
    paused: clinic.aiPaused,
    overrideQuota: clinic.aiTokenQuotaOverride,
    level: evaluation.level,
    blocking: evaluation.blocked,
    overageTokens: evaluation.overageTokens,
    estimatedCostUsd,
    resetsAt: periodStart(shiftPeriod(month, 1)).toISOString(),
  };
}

const realRows = (start: Date, end: Date, clinicId?: string): Prisma.AiUsageLogWhereInput => ({
  simulated: false,
  createdAt: { gte: start, lt: end },
  ...(clinicId ? { clinicId } : {}),
});

/** Tokens y costo del mes por clinica (solo filas reales). */
export async function usageByClinic(start: Date, end: Date, clinicIds?: string[]) {
  const rows = await prisma.aiUsageLog.groupBy({
    by: ["clinicId"],
    where: { ...realRows(start, end), ...(clinicIds ? { clinicId: { in: clinicIds } } : { clinicId: { not: null } }) },
    _sum: { totalTokens: true, estimatedCostUsd: true },
    _count: { estimatedCostUsd: true, _all: true },
  });
  return new Map(
    rows.map((r) => [
      r.clinicId as string,
      {
        tokens: num(r._sum.totalTokens),
        // Costo: null si ninguna fila tiene costo (precios sin configurar).
        cost: r._count.estimatedCostUsd > 0 ? round6(num(r._sum.estimatedCostUsd)) : null,
      },
    ])
  );
}

async function byFeature(start: Date, end: Date, clinicId?: string): Promise<AiFeatureUsageDto[]> {
  const rows = await prisma.aiUsageLog.groupBy({
    by: ["feature"],
    where: realRows(start, end, clinicId),
    _sum: { totalTokens: true, estimatedCostUsd: true },
    _count: { estimatedCostUsd: true },
  });
  const total = rows.reduce((s, r) => s + num(r._sum.totalTokens), 0);
  return rows
    .map((r) => {
      const tokens = num(r._sum.totalTokens);
      return {
        feature: r.feature,
        label: aiFeatureLabel(r.feature),
        tokens,
        pct: total > 0 ? Math.round((tokens / total) * 1000) / 10 : 0,
        estimatedCostUsd: r._count.estimatedCostUsd > 0 ? round6(num(r._sum.estimatedCostUsd)) : null,
      };
    })
    .filter((r) => r.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens);
}

/** Tokens por dia (hora de Chile) de todo el mes, con los dias sin uso en 0. */
async function byDay(month: string, start: Date, end: Date, clinicId?: string) {
  const rows = clinicId
    ? await prisma.$queryRaw<{ day: string; tokens: bigint }[]>`
        SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD') AS day,
               COALESCE(SUM("totalTokens"), 0)::bigint AS tokens
        FROM "AiUsageLog"
        WHERE "simulated" = false AND "createdAt" >= ${start} AND "createdAt" < ${end} AND "clinicId" = ${clinicId}
        GROUP BY 1`
    : await prisma.$queryRaw<{ day: string; tokens: bigint }[]>`
        SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD') AS day,
               COALESCE(SUM("totalTokens"), 0)::bigint AS tokens
        FROM "AiUsageLog"
        WHERE "simulated" = false AND "createdAt" >= ${start} AND "createdAt" < ${end}
        GROUP BY 1`;
  const map = new Map(rows.map((r) => [r.day, num(r.tokens)]));
  const out: { date: string; tokens: number; weekend: boolean }[] = [];
  for (let day = `${month}-01`; day.startsWith(month); day = addDaysToDateString(day, 1)) {
    const wd = weekdayOf(day);
    out.push({ date: day, tokens: map.get(day) ?? 0, weekend: wd === 0 || wd === 6 });
  }
  return out;
}

export async function getAiUsageBoard(monthParam: string | null, now = new Date()): Promise<AiUsageBoardDto> {
  const month = resolveMonth(monthParam, now);
  const { start, end } = monthRange(month);
  const prev = monthRange(shiftPeriod(month, -1));
  const settings = await getPlatformAiSettings({ fresh: true });

  const [totals, prevTotals, features, days, perClinic] = await Promise.all([
    prisma.aiUsageLog.aggregate({
      where: realRows(start, end),
      _sum: { totalTokens: true, estimatedCostUsd: true },
      _count: { estimatedCostUsd: true },
    }),
    prisma.aiUsageLog.aggregate({ where: realRows(prev.start, prev.end), _sum: { totalTokens: true } }),
    byFeature(start, end),
    byDay(month, start, end),
    usageByClinic(start, end),
  ]);

  const clinicIds = Array.from(perClinic.keys());
  const [clinics, mainFeatures] = await Promise.all([
    prisma.clinic.findMany({
      where: { id: { in: clinicIds } },
      select: {
        id: true,
        name: true,
        planName: true,
        aiTokenQuotaOverride: true,
        aiQuotaRule: true,
        aiPaused: true,
        plan: { select: { name: true, aiMonthlyTokenQuota: true } },
      },
    }),
    prisma.aiUsageLog.groupBy({
      by: ["clinicId", "feature"],
      where: { ...realRows(start, end), clinicId: { in: clinicIds } },
      _sum: { totalTokens: true },
    }),
  ]);
  const topFeature = new Map<string, { feature: string; tokens: number }>();
  for (const row of mainFeatures) {
    const id = row.clinicId as string;
    const tokens = num(row._sum.totalTokens);
    const current = topFeature.get(id);
    if (!current || tokens > current.tokens) topFeature.set(id, { feature: row.feature, tokens });
  }

  const byClient = clinics
    .map((c) => {
      const usage = perClinic.get(c.id) ?? { tokens: 0, cost: null };
      const quota = buildAiQuotaDto(c, usage.tokens, usage.cost, settings, month);
      const main = topFeature.get(c.id);
      return {
        clinicId: c.id,
        name: c.name,
        plan: c.plan?.name ?? c.planName,
        tokens: usage.tokens,
        quota: quota.quota,
        pct: quota.pct,
        estimatedCostUsd: usage.cost,
        mainFeature: main ? aiFeatureLabel(main.feature) : null,
        rule: quota.rule,
        paused: quota.paused,
        blocking: quota.blocking,
      };
    })
    .sort((a, b) => b.tokens - a.tokens);

  const totalCost = totals._count.estimatedCostUsd > 0 ? round6(num(totals._sum.estimatedCostUsd)) : null;
  const withUsage = byClient.filter((c) => c.tokens > 0).length;
  return {
    month,
    kpis: {
      tokens: num(totals._sum.totalTokens),
      tokensPrevMonth: num(prevTotals._sum.totalTokens),
      estimatedCostUsd: totalCost,
      clientsOverWarn: byClient.filter((c) => c.pct !== null && c.pct >= settings.warnThresholdPct).length,
      clientsOver95: byClient.filter((c) => c.pct !== null && c.pct >= 95).length,
      avgCostPerClientUsd: totalCost !== null && withUsage > 0 ? round6(totalCost / withUsage) : null,
      clientsWithUsage: withUsage,
    },
    byDay: days,
    byFeature: features,
    byClient,
    settings: settingsToDto(settings),
  };
}

export async function getClientAiUsage(clinicId: string, monthParam: string | null, now = new Date()): Promise<ClientAiUsageDto> {
  const month = resolveMonth(monthParam, now);
  const { start, end } = monthRange(month);
  const clinic = await prisma.clinic.findUnique({
    where: { id: clinicId },
    select: { aiTokenQuotaOverride: true, aiQuotaRule: true, aiPaused: true, plan: { select: { aiMonthlyTokenQuota: true } } },
  });
  if (!clinic) throw new GestionError("Cliente no encontrado.", 404);
  const settings = await getPlatformAiSettings({ fresh: true });
  const [perClinic, features, days, blockedCalls] = await Promise.all([
    usageByClinic(start, end, [clinicId]),
    byFeature(start, end, clinicId),
    byDay(month, start, end, clinicId),
    prisma.aiUsageLog.count({ where: { clinicId, blocked: true, createdAt: { gte: start, lt: end } } }),
  ]);
  const usage = perClinic.get(clinicId) ?? { tokens: 0, cost: null };
  return { month, quota: buildAiQuotaDto(clinic, usage.tokens, usage.cost, settings, month), byFeature: features, byDay: days, blockedCalls };
}

/** Cuota del mes en curso de un cliente (para la ficha y el PATCH de IA). */
export async function getClientAiQuota(clinicId: string, now = new Date()): Promise<AiQuotaDto> {
  return (await getClientAiUsage(clinicId, null, now)).quota;
}
