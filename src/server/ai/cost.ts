import type { AiTokenUsage } from "./types";

export type AiPrices = { inputUsdPerMillion: number | null; outputUsdPerMillion: number | null };

/** Costo estimado en USD con los precios por millon de tokens. null si falta algun precio o el uso. */
export function estimateCostUsd(usage: AiTokenUsage | undefined, prices: AiPrices | undefined | null): number | null {
  if (!usage || !prices) return null;
  if (prices.inputUsdPerMillion === null || prices.outputUsdPerMillion === null) return null;
  // Los tokens de razonamiento se cobran como salida.
  const cost =
    (usage.promptTokens * prices.inputUsdPerMillion + (usage.outputTokens + usage.thoughtsTokens) * prices.outputUsdPerMillion) /
    1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}
