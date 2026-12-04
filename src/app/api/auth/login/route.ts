import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { loginSchema } from "@/domain/auth/schemas/login.schema";
import { loginWithEmailPassword } from "@/server/auth/AuthServiceDb";
import { createSessionCookieValue } from "@/lib/session";
import { recordLogin, recordLoginFailed } from "@/server/audit/authEvents";
import { requestMeta } from "@/server/audit/AuditService";
import { prisma } from "@/lib/prisma";
import {
  IP_LIMITED_MESSAGE,
  LOCKED_MESSAGE,
  isIpLimited,
  lockedUntilFor,
  registerLoginFailure,
  registerLoginSuccess,
} from "@/server/auth/loginRateLimit";

function getSessionSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    console.error("[/api/auth/login] SESSION_SECRET no está definido");
    throw new Error("SESSION_SECRET no está definido");
  }
  return secret;
}

const GENERIC_ERROR = "No se pudo iniciar sesión. Revisa tus credenciales.";

/**
 * POST /api/auth/login
 * 1. Límite por IP (PS07): demasiados fallos desde la misma red responden 429.
 * 2. Valida el cuerpo con Zod.
 * 3. Si la cuenta (por su correo) está bloqueada por intentos fallidos, responde 429 sin revisar la contraseña,
 *    con el mismo mensaje exista o no la cuenta.
 * 4. Verifica correo y contraseña; un fallo suma al contador y puede bloquear la cuenta.
 * 5. Si todo está bien, reinicia el contador y crea la cookie de sesión httpOnly.
 */
export async function POST(req: Request) {
  const meta = requestMeta(req);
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
    const version = await prisma.user.findUnique({ where: { id: user.id }, select: { sessionVersion: true } });

    const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 8; // 8 horas de expiración
    const value = createSessionCookieValue(
      {
        userId: user.id,
        role: user.role,
        isSuperAdmin: user.isSuperAdmin ?? false,
        permissions: user.permissions ?? [],
        usesNewPlatform: user.usesNewPlatform ?? true,
        exp,
        mustChangePassword: user.mustChangePassword ?? false,
        sv: version?.sessionVersion ?? 0,
      },
      getSessionSecret()
    );

    cookies().set("mg_session", value, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      expires: new Date(exp * 1000),
    });

    await registerLoginSuccess({ email: user.email, ip: meta.ip, userId: user.id });
    await recordLogin(user.id, req);

    return NextResponse.json({ ok: true, user });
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
