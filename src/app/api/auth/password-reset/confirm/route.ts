import { NextResponse } from "next/server";
import { z } from "zod";
import { requestMeta } from "@/server/audit/AuditService";
import { INVALID_LINK_MESSAGE, PasswordResetError, confirmPasswordReset } from "@/server/auth/passwordReset";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { reportError } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    token: z.string().min(10).max(200),
    password: z.string().max(200),
  })
  .strict();

/**
 * POST /api/auth/password-reset/confirm  { token, password }
 * PS08: el enlace sirve una vez; guarda la contraseña nueva y cierra todas las sesiones de la persona.
 * La persona entra después con su contraseña nueva desde /login (no se abre sesión aquí).
 */
export async function POST(req: Request) {
  if (await isPublicRateLimited(req, "staffReset")) {
    return NextResponse.json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }, { status: 429 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: INVALID_LINK_MESSAGE }, { status: 400 });
  }
  const meta = await requestMeta(req);
  try {
    await confirmPasswordReset({ token: parsed.data.token, password: parsed.data.password, ip: meta.ip, userAgent: meta.userAgent });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PasswordResetError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    }
    console.error("[password-reset] Error al confirmar:", error instanceof Error ? error.message : error);
    await reportError(error, { source: "api", route: "/api/auth/password-reset/confirm", status: 500 });
    return NextResponse.json({ ok: false, error: "No se pudo cambiar la contraseña. Inténtalo de nuevo." }, { status: 500 });
  }
}
