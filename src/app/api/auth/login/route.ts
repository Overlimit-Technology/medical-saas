import { NextResponse } from "next/server";
import { loginSchema } from "@/domain/auth/schemas/login.schema";
import { loginWithEmailPassword } from "@/server/auth/AuthServiceDb";
import { recordLogin, recordLoginFailed } from "@/server/audit/authEvents";
import { requestMeta } from "@/server/audit/AuditService";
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
  isTrustedDevice,
  issueStaffSession,
  loadSessionUser,
  setPendingTwoFactor,
} from "@/server/auth/staffSession";

const GENERIC_ERROR = "No se pudo iniciar sesión. Revisa tus credenciales.";

/**
 * POST /api/auth/login
 * 1. Límite por IP (PS07): demasiados fallos desde la misma red responden 429.
 * 2. Valida el cuerpo con Zod.
 * 3. Si la cuenta (por su correo) está bloqueada por intentos fallidos, responde 429 sin revisar la contraseña,
 *    con el mismo mensaje exista o no la cuenta.
 * 4. Verifica correo y contraseña; un fallo suma al contador y puede bloquear la cuenta.
 * 5. PS06: si la persona tiene 2FA y este equipo no está recordado, no crea la sesión: deja un paso intermedio
 *    de 5 minutos y responde `mfaRequired` (el código se envía a /api/auth/login/verify). El intento recién
 *    cuenta como exitoso cuando el código es correcto.
 * 6. Si todo está bien, reinicia el contador y crea la cookie de sesión httpOnly.
 */
export async function POST(req: Request) {
  const meta = await requestMeta(req);
  let email = "";
  try {
    if (await isIpLimited(meta.ip)) {
      return NextResponse.json({ message: IP_LIMITED_MESSAGE, code: "IP_LIMITED" }, { status: 429 });
    }

    const body = await req.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ message: "Datos inválidos", issues: parsed.error.flatten() }, { status: 400 });
    }
    email = parsed.data.email;

    if (await lockedUntilFor(email)) {
      return NextResponse.json({ message: LOCKED_MESSAGE, code: "LOCKED" }, { status: 429 });
    }

    const user = await loginWithEmailPassword(parsed.data);
    const sessionUser = await loadSessionUser(user.id);
    if (!sessionUser) throw new Error("Credenciales inválidas");

    const enabledAt = sessionUser.totp?.enabledAt ?? null;
    if (enabledAt && !(await isTrustedDevice({ id: sessionUser.id, sessionVersion: sessionUser.sessionVersion, enabledAt }))) {
      await setPendingTwoFactor(sessionUser.id, sessionUser.sessionVersion);
      return NextResponse.json({ ok: true, mfaRequired: true, canRemember: !(await isSharedDevice()) });
    }

    await clearPendingTwoFactor();
    const { mfaSetup } = await issueStaffSession(user.id);
    await registerLoginSuccess({ email: user.email, ip: meta.ip, userId: user.id });
    await recordLogin(user.id, req);

    return NextResponse.json({ ok: true, user: { ...user, mfaSetup } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg.includes("Credenciales") && email) {
      await recordLoginFailed(email, req);
      const { lockedUntil } = await registerLoginFailure({ email, ip: meta.ip, userAgent: meta.userAgent });
      if (lockedUntil) {
        return NextResponse.json({ message: LOCKED_MESSAGE, code: "LOCKED" }, { status: 429 });
      }
      return NextResponse.json({ message: GENERIC_ERROR }, { status: 401 });
    }
    console.error("[POST /api/auth/login] Error:", msg || e);
    return NextResponse.json({ message: GENERIC_ERROR }, { status: 400 });
  }
}
