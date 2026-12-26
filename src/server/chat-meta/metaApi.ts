import { NextResponse } from "next/server";
import { canRunCampaigns } from "@/lib/permissions";
import { requireClinicSession, requireRole, type SessionContext } from "@/server/auth/requireSession";
import { MetaApiError, describeUnexpected } from "./embeddedSignup";
import { MetaNotConfiguredError } from "./metaEnv";
import { TemplateError, TemplateValidationError } from "./metaTemplates";
import { InboxError } from "./transport";
import { isCrmDemoMode } from "./crmMode";
import { ClinicalKeyError } from "@/server/security/fieldCrypto";
import { reportErrorNow } from "@/server/monitoring/errorMonitor";
import { classifyUnexpected } from "@/server/monitoring/scrub";

// Utilidades de las rutas /api/meta/*: autenticacion de ADMIN y respuestas de error coherentes.

const AUTH_MESSAGES: Record<string, number> = {
  "No autorizado.": 401,
  "Debes cambiar tu contraseña.": 403,
  "Debes activar el segundo factor (2FA) para continuar.": 403,
  "Acceso denegado.": 403,
  "La sede está suspendida. Contacta a soporte.": 403,
  "Clínica no seleccionada.": 400,
};

// 401 sin sesion, 403 sin permiso: nunca 500 por una denegacion.
export function authStatus(error: unknown) {
  return error instanceof Error ? (AUTH_MESSAGES[error.message] ?? null) : null;
}

/** Un error de conexión, de la base o del programa: su texto no le sirve a nadie en pantalla («connect ECONNREFUSED…»). */
function isTechnical(error: Error) {
  const code = String((error as Error & { code?: unknown }).code ?? "");
  return (
    Boolean(classifyUnexpected(error)) ||
    /^(Mongo|Prisma|Zod|Abort|Timeout|Fetch)/.test(error.name) ||
    /^(E[A-Z_]{3,}|P\d{4}|\d{5})$/.test(code) ||
    /\b(ECONN[A-Z]+|ENOTFOUND|ETIMEDOUT|mongo\w*|prisma|fetch failed|undefined|socket|topology)\b/i.test(error.message)
  );
}

// exposeMessage: los errores simples de la bandeja (conversacion no encontrada...) se muestran con 400, como en /api/chat-meta/messages.
export async function errorResponse(error: unknown, fallback: string, options: { exposeMessage?: boolean } = {}) {
  const status = authStatus(error);
  if (status && error instanceof Error) {
    return NextResponse.json({ ok: false, error: error.message }, { status });
  }
  if (error instanceof ClinicalKeyError) {
    return NextResponse.json({ ok: false, code: error.code, error: error.message }, { status: 503 });
  }
  if (error instanceof MetaNotConfiguredError) {
    return NextResponse.json(
      { ok: false, code: "META_NOT_CONFIGURED", error: error.message, missing: error.status.missing.map((item) => item.name) },
      { status: 503 }
    );
  }
  if (error instanceof InboxError) {
    return NextResponse.json({ ok: false, code: error.code, error: error.message }, { status: error.status });
  }
  if (error instanceof TemplateValidationError) {
    return NextResponse.json({ ok: false, code: "VALIDATION", error: error.message }, { status: 400 });
  }
  if (error instanceof TemplateError) {
    return NextResponse.json({ ok: false, code: error.code, error: error.message }, { status: error.status });
  }
  if (error instanceof MetaApiError) {
    return NextResponse.json(
      { ok: false, code: error.code, error: error.message },
      { status: error.status }
    );
  }
  const cipher = describeUnexpected(error);
  if (cipher) return NextResponse.json({ ok: false, code: "SECRET_BOX", error: cipher }, { status: 503 });
  if (options.exposeMessage && error instanceof Error && !isTechnical(error)) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  }
  console.error("[meta-api]", error instanceof Error ? error.message : error);
  await reportErrorNow(error, { source: "api", route: "mensajes", status: 500 });
  return NextResponse.json({ ok: false, error: fallback }, { status: 500 });
}

// Solo ADMIN de la sede. En peticiones que modifican datos exige mismo origen (defensa CSRF).
export async function requireMetaAdmin(req: Request, options: { mutating: boolean }): Promise<SessionContext> {
  if (options.mutating) {
    const origin = req.headers.get("origin");
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    if (origin && host && new URL(origin).host !== host) {
      throw new Error("Acceso denegado.");
    }
  }
  const session = await requireClinicSession();
  requireRole(session, ["ADMIN"]);
  return session;
}

// ADMIN o quien tenga el permiso CHAT_META (bandeja). Mismo origen en peticiones que modifican datos.
export async function requireMetaChat(req: Request, options: { mutating: boolean }): Promise<SessionContext> {
  if (options.mutating) assertSameOrigin(req);
  const session = await requireClinicSession();
  requireRole(session, ["ADMIN"], "CHAT_META");
  return session;
}

// Difundir una campaña: además del permiso de campañas pide el de la bandeja, porque muestra a quienes ya escribieron.
export async function requireMetaCampaigns(req: Request, options: { mutating: boolean }): Promise<SessionContext> {
  const session = await requireMetaChat(req, options);
  if (!canRunCampaigns(session)) throw new Error("Acceso denegado.");
  return session;
}

function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (origin && host && new URL(origin).host !== host) throw new Error("Acceso denegado.");
}

// En modo prototipo las conexiones son simuladas: las rutas que tocan conexiones reales se bloquean
// para no mezclar datos de ejemplo con reales.
export function demoModeBlocked() {
  if (!isCrmDemoMode()) return null;
  return NextResponse.json(
    { ok: false, code: "DEMO_MODE", error: "El CRM está en modo prototipo: las conexiones son simuladas. Usa los botones del prototipo." },
    { status: 409 }
  );
}
