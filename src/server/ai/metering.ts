import { estimateCostUsd } from "./cost";
import { AiQuotaExceededError } from "./quota";
import type { AiAudioInput, AiCallContext, AiJsonRequest, AiJsonResponse, AiProvider, AiTokenUsage } from "./types";

// Envoltorio del proveedor de IA que mide tokens y aplica la cuota de la clinica.
// - Si la evaluacion de la cuota falla (p. ej. base caida), la llamada SIGUE (fail-open).
// - Si el registro falla, la respuesta igual llega.
// - Si el proveedor lanza, se registra success=false y se relanza el MISMO error.
// Sin ctx no se envuelve nada (getAiProvider() sin argumentos se comporta como antes).

export type MeteringPolicy = {
  blocked: boolean;
  reason: "PAUSA_MANUAL" | "CUOTA_AGOTADA" | null;
  prices: { inputUsdPerMillion: number | null; outputUsdPerMillion: number | null };
};

export type MeteringRecord = {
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

export type MeteringDeps = {
  getPolicy: (clinicId: string, now: Date) => Promise<MeteringPolicy | null>;
  record: (row: MeteringRecord) => Promise<void>;
  now: () => Date;
};

// Dependencias reales cargadas de forma diferida: asi las pruebas con fakes no tocan la base.
export const defaultMeteringDeps: MeteringDeps = {
  async getPolicy(clinicId, now) {
    const { getClinicAiPolicy } = await import("./usage");
    const policy = await getClinicAiPolicy(clinicId, now);
    if (!policy) return null;
    return { blocked: policy.evaluation.blocked, reason: policy.evaluation.reason, prices: policy.prices };
  },
  async record(row) {
    const { recordAiUsage } = await import("./usage");
    await recordAiUsage(row);
  },
  now: () => new Date(),
};

function providerName(provider: AiProvider): string {
  return provider.constructor?.name === "MockProvider" ? "mock" : "gemini";
}

export function withAiMetering(provider: AiProvider, ctx: AiCallContext, deps: MeteringDeps = defaultMeteringDeps): AiProvider {
  const safeRecord = async (row: MeteringRecord) => {
    try {
      await deps.record(row);
    } catch (error) {
      console.error("[ai-metering] no se pudo registrar el consumo:", error instanceof Error ? error.message : error);
    }
  };

  const run = async (call: () => Promise<AiJsonResponse>): Promise<AiJsonResponse> => {
    let policy: MeteringPolicy | null = null;
    if (ctx.clinicId) {
      try {
        policy = await deps.getPolicy(ctx.clinicId, deps.now());
      } catch (error) {
        // Fail-open: si no se puede revisar la cuota, se permite la llamada.
        console.error("[ai-metering] no se pudo revisar la cuota; se permite la llamada:", error instanceof Error ? error.message : error);
        policy = null;
      }
      if (policy?.blocked) {
        await safeRecord({
          clinicId: ctx.clinicId,
          userId: ctx.userId ?? null,
          feature: ctx.feature,
          provider: providerName(provider),
          model: "-",
          simulated: false,
          success: false,
          blocked: true,
        });
        throw new AiQuotaExceededError(policy.reason ?? "CUOTA_AGOTADA");
      }
    }

    let response: AiJsonResponse;
    try {
      response = await call();
    } catch (error) {
      await safeRecord({
        clinicId: ctx.clinicId,
        userId: ctx.userId ?? null,
        feature: ctx.feature,
        provider: providerName(provider),
        model: "-",
        simulated: providerName(provider) === "mock",
        success: false,
      });
      throw error;
    }

    await safeRecord({
      clinicId: ctx.clinicId,
      userId: ctx.userId ?? null,
      feature: ctx.feature,
      provider: response.provider,
      model: response.model,
      usage: response.usage,
      simulated: response.simulated,
      success: true,
      estimatedCostUsd: response.simulated ? null : estimateCostUsd(response.usage, policy?.prices),
    });
    return response;
  };

  return {
    generateJson: (request: AiJsonRequest) => run(() => provider.generateJson(request)),
    generateJsonFromAudio: (request: AiJsonRequest & { audio: AiAudioInput }) => run(() => provider.generateJsonFromAudio(request)),
  };
}
