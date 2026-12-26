import { NextResponse } from "next/server";
import { z } from "zod";
import { requestMeta } from "@/server/audit/AuditService";
import { confirmTotpSetup } from "@/server/auth/twoFactor";
import { issueStaffSession } from "@/server/auth/staffSession";
import { currentTwoFactorUser, twoFactorErrorResponse } from "@/server/auth/twoFactorHttp";

const schema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Escribe los 6 dígitos que muestra la app.") });

/**
 * POST /api/auth/two-factor/enable { code } → activa el 2FA y devuelve los 10 códigos de recuperación (una sola vez).
 * Renueva la sesión: si la política lo exigía, deja de estar pendiente.
 */
export async function POST(req: Request) {
  try {
    const { user } = await currentTwoFactorUser();
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Código inválido." }, { status: 400 });
    const meta = await requestMeta(req);
    const { recoveryCodes } = await confirmTotpSetup({ userId: user.id, code: parsed.data.code, ip: meta.ip, userAgent: meta.userAgent });
    await issueStaffSession(user.id);
    return NextResponse.json({ ok: true, recoveryCodes }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return twoFactorErrorResponse(error, "No se pudo activar el segundo factor.");
  }
}
