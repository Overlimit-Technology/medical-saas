import { NextResponse } from "next/server";

/** Respuesta de error con el código correcto: 401 sin sesión, 403 sin permiso, 400 en lo demás. */
export function apiError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback;
  const lower = message.toLowerCase();
  const status = lower.includes("no autorizado")
    ? 401
    : lower.includes("acceso denegado") || lower.includes("clinica no seleccionada") || lower.includes("cambiar tu contrasena")
      ? 403
      : 400;
  return NextResponse.json({ ok: false, error: status === 403 ? "No tienes acceso a esta información." : message }, { status });
}
