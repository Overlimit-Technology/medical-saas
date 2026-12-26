import { NextResponse } from "next/server";
import { z } from "zod";
import { requestMeta } from "@/server/audit/AuditService";
import { requestPasswordReset } from "@/server/auth/passwordReset";
import { trustedAppOrigin } from "@/server/http/trustedOrigin";

export const dynamic = "force-dynamic";

const schema = z.object({ email: z.string().trim().email().max(200) }).strict();
/** Tiempo mínimo de respuesta: que no se note si se envió un correo (existe la cuenta) o no. */
const MIN_RESPONSE_MS = 1500;
const SAME_ANSWER = "Si el correo es de una cuenta de Zensya, te enviamos un enlace para restablecer la contraseña. Revisa tu bandeja (y la carpeta de spam).";

/**
 * POST /api/auth/password-reset/request  { email }
 * PS08: siempre responde lo mismo, exista o no la cuenta. Límites por cuenta e IP en el servicio.
 */
export async function POST(req: Request) {
  const started = Date.now();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Escribe un correo válido." }, { status: 400 });
  }
  const meta = await requestMeta(req);
  const origin = trustedAppOrigin(req);
  try {
    if (origin) {
      await requestPasswordReset({ email: parsed.data.email, ip: meta.ip, userAgent: meta.userAgent, origin });
    } else {
      console.error("[password-reset] Falta APP_PUBLIC_URL: no se envía el enlace.");
    }
  } catch (error) {
    // El error no se muestra: la respuesta tiene que ser la misma.
    console.error("[password-reset] No se pudo enviar el enlace:", error instanceof Error ? error.message : error);
  }
  const wait = MIN_RESPONSE_MS - (Date.now() - started);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  return NextResponse.json({ ok: true, message: SAME_ANSWER });
}
