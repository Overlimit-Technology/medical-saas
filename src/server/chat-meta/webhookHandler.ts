import { NextResponse } from "next/server";
import { getAppSecret, getVerifyToken, safeEqual } from "./metaEnv";
import { processMetaWebhook } from "./processMetaWebhook";
import { isValidMetaSignature } from "./metaWebhook";
import { MAX_WEBHOOK_BODY_BYTES, clientIp, isRateLimited } from "./webhookGuards";

// Logica compartida por el webhook unico (/api/webhooks/meta) y las URLs antiguas
// (/api/webhooks/meta/whatsapp y /instagram), que reenvian al mismo procesador.

function notConfigured(variable: string) {
  return NextResponse.json(
    {
      ok: false,
      code: "META_NOT_CONFIGURED",
      error: `Falta ${variable} en el servidor. Revisa docs/CRM-META-TECH-PROVIDER.md.`,
    },
    { status: 503 }
  );
}

// Verificacion del webhook en el panel de Meta (hub.challenge). Token comparado en tiempo constante.
export function handleMetaWebhookVerification(url: URL) {
  const expected = getVerifyToken();
  if (!expected) return notConfigured("META_WEBHOOK_VERIFY_TOKEN");

  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge") ?? "";

  if (mode === "subscribe" && token && safeEqual(token, expected)) {
    // El challenge se devuelve como texto plano; se limita a caracteres seguros.
    return new NextResponse(/^[\w.-]{0,200}$/.test(challenge) ? challenge : "", {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return NextResponse.json({ ok: false, error: "Webhook no verificado." }, { status: 403 });
}

export async function handleMetaWebhookEvent(req: Request) {
  // 1) Limite por IP antes de leer o procesar nada.
  if (isRateLimited(`webhook:${clientIp(req.headers)}`)) {
    return NextResponse.json({ ok: false, error: "Demasiadas solicitudes." }, { status: 429 });
  }

  const declaredLength = Number(req.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_WEBHOOK_BODY_BYTES) {
    return NextResponse.json({ ok: false, error: "Cuerpo demasiado grande." }, { status: 413 });
  }

  // 2) Firma HMAC-SHA256 con el App Secret global, sobre el cuerpo crudo.
  const secret = getAppSecret();
  if (!secret) return notConfigured("META_APP_SECRET");

  const rawBody = await req.text();
  if (Buffer.byteLength(rawBody, "utf8") > MAX_WEBHOOK_BODY_BYTES) {
    return NextResponse.json({ ok: false, error: "Cuerpo demasiado grande." }, { status: 413 });
  }
  if (!isValidMetaSignature(rawBody, req.headers.get("x-hub-signature-256"), secret)) {
    return NextResponse.json({ ok: false, error: "Firma invalida." }, { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("no objeto");
    payload = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "JSON invalido." }, { status: 400 });
  }

  // 3) Enrutar por activo y guardar. Los eventos de activos no conectados se ignoran con 200.
  try {
    const result = await processMetaWebhook(payload);
    if (result.ignored > 0) {
      console.info("[meta-webhook] eventos de activos no conectados ignorados", { count: result.ignored });
    }
    if (result.failed > 0) {
      // 500 hace que Meta reintente; lo ya guardado no se duplica.
      return NextResponse.json({ ok: false, error: "No se pudo procesar el webhook." }, { status: 500 });
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("[meta-webhook] error procesando evento", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: "No se pudo procesar el webhook." }, { status: 500 });
  }
}
