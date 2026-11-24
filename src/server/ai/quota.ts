// Regla de la cuota mensual de tokens de IA por clinica. Funcion pura (docs/SUPERADMIN-GESTION.md, 3.3).
// Por defecto NADA se bloquea: solo bloquea la pausa manual o la regla PAUSAR con una cuota definida y agotada.

export type AiQuotaRuleValue = "AVISAR" | "PAUSAR" | "COBRAR_EXCESO";

export type QuotaInput = {
  used: number;
  quota: number | null;
  rule: AiQuotaRuleValue;
  paused: boolean;
  warnThresholdPct?: number;
};

export type QuotaEvaluation = {
  blocked: boolean;
  reason: "PAUSA_MANUAL" | "CUOTA_AGOTADA" | null;
  level: "ok" | "aviso" | "excedida";
  pct: number | null;
  overageTokens: number;
};

export const AI_QUOTA_PAUSED_MESSAGE =
  "La IA de esta clínica está pausada porque alcanzó su cuota mensual o fue pausada por Zensya. Escríbenos para ampliarla.";

export class AiQuotaExceededError extends Error {
  readonly code = "AI_QUOTA_PAUSED" as const;
  readonly status = 429 as const;
  constructor(readonly reason: "PAUSA_MANUAL" | "CUOTA_AGOTADA" = "CUOTA_AGOTADA") {
    super(AI_QUOTA_PAUSED_MESSAGE);
    this.name = "AiQuotaExceededError";
  }
}

export function isAiQuotaExceededError(error: unknown): error is AiQuotaExceededError {
  return (
    error instanceof AiQuotaExceededError ||
    (typeof error === "object" && error !== null && (error as { code?: unknown }).code === "AI_QUOTA_PAUSED")
  );
}

export function evaluateQuota(input: QuotaInput): QuotaEvaluation {
  const warn = input.warnThresholdPct ?? 80;
  const used = Math.max(0, input.used);
  const hasQuota = input.quota !== null && input.quota !== undefined;
  const quota = hasQuota ? Math.max(0, input.quota as number) : null;

  let pct: number | null = null;
  if (quota !== null) pct = quota === 0 ? (used > 0 ? 100 : 0) : Math.round((used / quota) * 1000) / 10;
  const level: QuotaEvaluation["level"] = pct === null ? "ok" : pct >= 100 ? "excedida" : pct >= warn ? "aviso" : "ok";
  const overageTokens = quota !== null ? Math.max(0, used - quota) : 0;

  if (input.paused) return { blocked: true, reason: "PAUSA_MANUAL", level, pct, overageTokens };
  if (input.rule === "PAUSAR" && quota !== null && used >= quota) {
    return { blocked: true, reason: "CUOTA_AGOTADA", level: "excedida", pct, overageTokens };
  }
  return { blocked: false, reason: null, level, pct, overageTokens };
}
