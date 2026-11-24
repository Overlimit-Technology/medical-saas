import { GeminiProvider } from "./providers/gemini";
import { MockProvider } from "./providers/mock";
import { withAiMetering } from "./metering";
import type { AiCallContext, AiProvider } from "./types";

/**
 * Elige el proveedor por entorno.
 * - AI_PROVIDER=mock fuerza la simulacion.
 * - Sin AI_PROVIDER, usa Gemini si hay GEMINI_API_KEY y simula si no la hay.
 * Para cambiar de proveedor en produccion solo se agrega otro adaptador aqui.
 *
 * Con `ctx` (clinica, usuario y funcion) la llamada se mide en AiUsageLog y respeta la cuota de IA de la
 * clinica (docs/SUPERADMIN-GESTION.md, seccion 7). Toda funcion nueva de IA debe pasar `ctx`; sin `ctx`
 * el proveedor se devuelve tal cual, sin medir.
 */
export function getAiProvider(ctx?: AiCallContext): AiProvider {
  const provider = resolveProvider();
  return ctx ? withAiMetering(provider, ctx) : provider;
}

function resolveProvider(): AiProvider {
  const choice = process.env.AI_PROVIDER?.trim().toLowerCase();
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (choice === "mock" || (!choice && !apiKey)) {
    return new MockProvider();
  }

  if (!apiKey) {
    throw new Error("Falta GEMINI_API_KEY en el entorno.");
  }

  return new GeminiProvider(apiKey);
}

export type { AiProvider, AiJsonRequest, AiJsonResponse, AiCallContext, AiTokenUsage } from "./types";
