import { NextResponse } from "next/server";
import { startTotpSetup } from "@/server/auth/twoFactor";
import { currentTwoFactorUser, twoFactorErrorResponse } from "@/server/auth/twoFactorHttp";

/** POST /api/auth/two-factor/setup → secreto nuevo pendiente: QR (data URL) y código para escribir a mano. */
export async function POST() {
  try {
    const { user } = await currentTwoFactorUser();
    const setup = await startTotpSetup(user);
    return NextResponse.json({ ok: true, qrDataUrl: setup.qrDataUrl, manualKey: setup.manualKey }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return twoFactorErrorResponse(error, "No se pudo preparar el segundo factor.");
  }
}
