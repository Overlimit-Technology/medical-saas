import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { CashError } from "./CashService";

const STATUS = { AUTH_REQUIRED: 403, NO_SHIFT: 409, NOT_FOUND: 404, CONFLICT: 409, INVALID: 400 } as const;

/** Respuesta de error de caja: conserva el código para que la pantalla sepa qué pedir (p. ej. autorización). */
export function cashError(error: unknown, fallback: string) {
  if (error instanceof CashError) return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status: STATUS[error.code] });
  return apiError(error, fallback);
}
