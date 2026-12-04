import { NextResponse } from "next/server";
import { ClinicalKeyError } from "@/server/security/fieldCrypto";

/** Respuesta de error con el código correcto: 401 sin sesión, 403 sin permiso, 400 en lo demás. */
export function apiError(error: unknown, fallback: string) {
  // PS09: problema con la clave de cifrado clínico (falta, inválida o no coincide).
  if (error instanceof ClinicalKeyError) {
    return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status: 503 });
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
    : lower.includes("acceso denegado") || lower.includes("clinica no seleccionada") || lower.includes("cambiar tu contrasena") || lower.includes("segundo factor (2fa) para continuar")
      ? 403
      : 400;
  return NextResponse.json({ ok: false, error: status === 403 ? "No tienes acceso a esta información." : message }, { status });
}
