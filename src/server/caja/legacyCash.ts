import { NextResponse } from "next/server";

/** 1.4 · La caja diaria antigua quedó solo para consulta: sus escrituras responden 410 (Gone). */
export const LEGACY_CASH_MESSAGE = "La caja diaria anterior quedó solo para consulta. Registra cobros, ingresos y egresos en Caja, con un turno abierto.";

export function legacyCashGone() {
  return NextResponse.json({ ok: false, code: "LEGACY_CASH_READ_ONLY", error: LEGACY_CASH_MESSAGE }, { status: 410 });
}
