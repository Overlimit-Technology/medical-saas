import { NextResponse } from "next/server";

/**
 * 3.1 · Webhook de Klap (PREPARADO). TODO(klap): validar la firma y el formato cuando Klap entregue su
 * documentación; después, consultar el estado con el token de la sede y llamar a applyRemotePayment.
 */
export async function POST() {
  return NextResponse.json({ ok: false, error: "Klap todavía no está habilitado." }, { status: 501 });
}
