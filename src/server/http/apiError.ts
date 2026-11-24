import { NextResponse } from "next/server";

/** Respuesta de error con el código correcto: 401 sin sesión, 403 sin permiso, 400 en lo demás. */
export function apiError(error: unknown, fallback: string) {
  // IA pausada por cuota o por Zensya (src/server/ai/quota.ts): 429 con el mensaje claro.
  if (typeof error === "object" && error !== null && (error as { code?: unknown }).code === "AI_QUOTA_PAUSED") {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : fallback, code: "AI_QUOTA_PAUSED" },
      { status: 429 }
    );
  }
  const message = error instanceof Error ? error.message : fallback;
  const lower = message.toLowerCase();
  // QA sesión 10: si falta un servicio externo (p. ej. la base del chat), no mostrar el texto técnico.
  if (lower.includes("mongodb") || lower.includes("mongoserver") || lower.includes("econnrefused")) {
    console.error("[apiError] servicio no disponible:", message);
    return NextResponse.json(
      { ok: false, error: "Esta sección no está disponible en este momento. Inténtalo más tarde o avísale al administrador." },
      { status: 503 }
    );
  }
  const status = lower.includes("no autorizado")
    ? 401
    : lower.includes("acceso denegado") || lower.includes("clinica no seleccionada") || lower.includes("cambiar tu contrasena")
      ? 403
      : 400;
  return NextResponse.json({ ok: false, error: status === 403 ? "No tienes acceso a esta información." : message }, { status });
}
