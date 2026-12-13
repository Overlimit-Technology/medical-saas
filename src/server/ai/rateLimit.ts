import { isRateLimitedShared } from "@/server/rateLimit/sharedRateLimit";

// Límite por usuario para proteger la cuota del proveedor de IA. Compartido entre instancias.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 8;

export function isAiRateLimited(userId: string): Promise<boolean> {
  return isRateLimitedShared(`ai:${userId}`, WINDOW_MS, MAX_PER_WINDOW);
}
