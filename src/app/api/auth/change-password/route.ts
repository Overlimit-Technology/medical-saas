import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hashPassword, verifyPassword } from "@/lib/password";
import { issueStaffSession } from "@/server/auth/staffSession";
import { requireAuthSession } from "@/server/auth/requireSession";
import { recordPasswordChanged } from "@/server/audit/authEvents";
import { resetLoginCounter } from "@/server/auth/loginRateLimit";

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "La contrasena actual es obligatoria"),
  newPassword: z.string().min(8, "La nueva contrasena debe tener al menos 8 caracteres"),
});


export async function POST(req: Request) {
  try {
    const session = await requireAuthSession({ allowPendingTwoFactor: true });
    const body = await req.json().catch(() => null);
    const parsed = changePasswordSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid payload", issues: parsed.error.flatten() },
        { status: 400 }
      );
    }

    if (parsed.data.currentPassword === parsed.data.newPassword) {
      return NextResponse.json(
        { ok: false, error: "La nueva contrasena debe ser distinta." },
        { status: 400 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: { passwordHash: true, isSuperAdmin: true, permissions: true, email: true },
    });

    if (!user || !user.passwordHash) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    const isPasswordValid = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
    if (!isPasswordValid) {
      return NextResponse.json(
        { ok: false, error: "Contrasena actual incorrecta." },
        { status: 400 }
      );
    }

    const passwordHash = await hashPassword(parsed.data.newPassword);
    // PS08: subir la versión cierra las demás sesiones abiertas; esta recibe una cookie nueva más abajo.
    await prisma.user.update({
      where: { id: session.userId },
      data: { passwordHash, mustChangePassword: false, sessionVersion: { increment: 1 } },
    });
    await resetLoginCounter({ email: user.email, userId: session.userId, kind: "reset" });
    await recordPasswordChanged(session.userId, req);

    // PS06: la sesión nueva se arma desde la base (incluye la marca de 2FA pendiente si la política lo exige).
    const { mfaSetup } = await issueStaffSession(session.userId);
    return NextResponse.json({ ok: true, mfaSetup }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo actualizar la contrasena.";
    const status = message.includes("No autorizado") ? 401 : 400;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
