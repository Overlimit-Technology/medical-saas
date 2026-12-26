import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/password";
import { requireAuthSession } from "@/server/auth/requireSession";
import { registerLoginFailure } from "@/server/auth/loginRateLimit";
import { requestMeta } from "@/server/audit/AuditService";
import { TwoFactorError } from "@/server/auth/twoFactor";

/** PS06 · Utilidades de las rutas /api/auth/two-factor/*: la persona solo gestiona su propio 2FA. */
export async function currentTwoFactorUser() {
  const session = await requireAuthSession({ allowPendingTwoFactor: true });
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, email: true, role: true, isSuperAdmin: true, status: true, passwordHash: true, sessionVersion: true },
  });
  if (!user || user.status !== "ACTIVE" || (session.sv ?? 0) !== user.sessionVersion) throw new Error("No autorizado.");
  return { session, user };
}

/** Pide la contraseña actual para acciones sensibles; un fallo suma al contador de intentos (PS07). */
export async function assertCurrentPassword(user: { email: string; passwordHash: string | null }, password: unknown, req: Request) {
  const ok = typeof password === "string" && password.length > 0 && user.passwordHash ? await verifyPassword(password, user.passwordHash) : false;
  if (!ok) {
    const meta = await requestMeta(req);
    await registerLoginFailure({ email: user.email, ip: meta.ip, userAgent: meta.userAgent });
    throw new TwoFactorError("La contraseña no es correcta.", 400);
  }
}

export function twoFactorErrorResponse(error: unknown, fallback: string) {
  if (error instanceof TwoFactorError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  const message = error instanceof Error ? error.message : "";
  if (message === "No autorizado.") return NextResponse.json({ ok: false, error: message }, { status: 401 });
  if (/SecretBox|CREDENTIALS_ENCRYPTION_KEY/.test(message)) {
    console.error("[two-factor] falta la clave de cifrado", message);
    return NextResponse.json({ ok: false, error: "El segundo factor no está disponible en este momento. Avísale a soporte." }, { status: 503 });
  }
  console.error("[two-factor]", message || error);
  return NextResponse.json({ ok: false, error: fallback }, { status: 400 });
}
