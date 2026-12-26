import { NextResponse } from "next/server";
import { requestMeta } from "@/server/audit/AuditService";
import { disableTwoFactor } from "@/server/auth/twoFactor";
import { assertCurrentPassword, currentTwoFactorUser, twoFactorErrorResponse } from "@/server/auth/twoFactorHttp";

/** POST /api/auth/two-factor/disable { password } → desactiva el 2FA propio (no si la política lo exige). */
export async function POST(req: Request) {
  try {
    const { user } = await currentTwoFactorUser();
    const body = (await req.json().catch(() => null)) as { password?: unknown } | null;
    await assertCurrentPassword(user, body?.password, req);
    const meta = await requestMeta(req);
    await disableTwoFactor({ user, ip: meta.ip, userAgent: meta.userAgent });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return twoFactorErrorResponse(error, "No se pudo desactivar el segundo factor.");
  }
}
