import { NextResponse } from "next/server";
import { z } from "zod";
import { recordLogin } from "@/server/audit/authEvents";
import { AuditService, requestMeta } from "@/server/audit/AuditService";
import {
  IP_LIMITED_MESSAGE,
  LOCKED_MESSAGE,
  isIpLimited,
  lockedUntilFor,
  registerLoginFailure,
  registerLoginSuccess,
} from "@/server/auth/loginRateLimit";
import {
  clearPendingTwoFactor,
  isSharedDevice,
  issueStaffSession,
  loadSessionUser,
  readPendingTwoFactor,
  setTrustedDevice,
} from "@/server/auth/staffSession";
import { INVALID_CODE_MESSAGE, verifySecondFactor } from "@/server/auth/twoFactor";
import { prisma } from "@/lib/prisma";

const schema = z.object({
  code: z.string().trim().min(6).max(20),
  remember: z.boolean().optional(),
});

const EXPIRED_MESSAGE = "La verificación venció. Vuelve a ingresar tu correo y tu contraseña.";

/**
 * POST /api/auth/login/verify { code, remember? }
 * PS06 · Segundo paso del ingreso: con el paso intermedio vigente (cookie `mg_mfa`, 5 minutos) verifica el código
 * de la app o un código de recuperación. Un código equivocado cuenta como intento fallido (PS07), así que tras
 * 5 fallos la cuenta queda bloqueada igual que con la contraseña.
 */
export async function POST(req: Request) {
  const meta = await requestMeta(req);
  try {
    if (await isIpLimited(meta.ip)) {
      return NextResponse.json({ message: IP_LIMITED_MESSAGE, code: "IP_LIMITED" }, { status: 429 });
    }
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ message: "Escribe el código de 6 dígitos o un código de recuperación." }, { status: 400 });
    }

    const pending = await readPendingTwoFactor();
    const user = pending ? await loadSessionUser(pending.u) : null;
    if (!pending || !user || user.status !== "ACTIVE" || user.sessionVersion !== pending.sv || !user.totp?.enabledAt) {
      await clearPendingTwoFactor();
      return NextResponse.json({ message: EXPIRED_MESSAGE, code: "EXPIRED" }, { status: 401 });
    }

    if (await lockedUntilFor(user.email)) {
      await clearPendingTwoFactor();
      return NextResponse.json({ message: LOCKED_MESSAGE, code: "LOCKED" }, { status: 429 });
    }

    const result = await verifySecondFactor(user.id, parsed.data.code);
    if (!result.ok) {
      const { lockedUntil } = await registerLoginFailure({ email: user.email, ip: meta.ip, userAgent: meta.userAgent });
      if (lockedUntil) {
        await clearPendingTwoFactor();
        return NextResponse.json({ message: LOCKED_MESSAGE, code: "LOCKED" }, { status: 429 });
      }
      return NextResponse.json({ message: INVALID_CODE_MESSAGE, code: "INVALID_CODE" }, { status: 401 });
    }

    await clearPendingTwoFactor();
    const { mfaSetup } = await issueStaffSession(user.id);
    if (parsed.data.remember && !(await isSharedDevice())) {
      await setTrustedDevice({ id: user.id, sessionVersion: user.sessionVersion, enabledAt: user.totp.enabledAt });
    }
    await registerLoginSuccess({ email: user.email, ip: meta.ip, userId: user.id });
    await recordLogin(user.id, req);

    if (result.method === "recovery") {
      const clinics = await prisma.clinicMembership.findMany({ where: { userId: user.id, status: "ACTIVE" }, select: { clinicId: true } });
      await Promise.all(
        clinics.map(({ clinicId }) =>
          AuditService.record({
            clinicId,
            actorId: user.id,
            module: "auth",
            action: "two_factor_recovery_used",
            security: true,
            summary: `Entró con un código de recuperación (le quedan ${result.recoveryLeft})`,
            ip: meta.ip,
            userAgent: meta.userAgent,
          }),
        ),
      );
    }

    return NextResponse.json({
      ok: true,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        isSuperAdmin: user.isSuperAdmin,
        mustChangePassword: user.mustChangePassword,
        mfaSetup,
      },
      usedRecoveryCode: result.method === "recovery",
      recoveryLeft: result.recoveryLeft,
    });
  } catch (error) {
    console.error("[POST /api/auth/login/verify]", error instanceof Error ? error.message : error);
    return NextResponse.json({ message: "No se pudo verificar el código. Intenta de nuevo." }, { status: 400 });
  }
}
