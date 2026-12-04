import { NextResponse } from "next/server";
import { twoFactorStatus } from "@/server/auth/twoFactor";
import { currentTwoFactorUser, twoFactorErrorResponse } from "@/server/auth/twoFactorHttp";

export const dynamic = "force-dynamic";

/** GET /api/auth/two-factor → estado del 2FA de la persona (activo, códigos que le quedan y si es obligatorio). */
export async function GET() {
  try {
    const { user } = await currentTwoFactorUser();
    return NextResponse.json({ ok: true, ...(await twoFactorStatus(user)) });
  } catch (error) {
    return twoFactorErrorResponse(error, "No se pudo leer el estado del segundo factor.");
  }
}
