import { NextResponse } from "next/server";
import { requestMeta } from "@/server/audit/AuditService";
import { regenerateRecoveryCodes } from "@/server/auth/twoFactor";
import { assertCurrentPassword, currentTwoFactorUser, twoFactorErrorResponse } from "@/server/auth/twoFactorHttp";

/** POST /api/auth/two-factor/recovery-codes { password } → 10 códigos nuevos; los anteriores dejan de servir. */
export async function POST(req: Request) {
  try {
    const { user } = await currentTwoFactorUser();
    const body = (await req.json().catch(() => null)) as { password?: unknown } | null;
    await assertCurrentPassword(user, body?.password, req);
    const meta = await requestMeta(req);
    const recoveryCodes = await regenerateRecoveryCodes({ userId: user.id, ip: meta.ip, userAgent: meta.userAgent });
    return NextResponse.json({ ok: true, recoveryCodes }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return twoFactorErrorResponse(error, "No se pudieron generar códigos nuevos.");
  }
}
