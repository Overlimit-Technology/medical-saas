import { NextResponse } from "next/server";
import { getAppSecret } from "@/server/chat-meta/metaEnv";
import { clientIp, isRateLimited } from "@/server/chat-meta/webhookGuards";
import { parseSignedRequest, publicBaseUrl, recordDeletionRequest } from "@/server/chat-meta/dataDeletion";
import { reportError } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";

// Data Deletion Request Callback de Meta (URL publica; se registra en Configuracion de la app > Basica).
// Valida signed_request con META_APP_SECRET, registra la solicitud y responde url + confirmation_code.
export async function POST(req: Request) {
  if (isRateLimited(`deletion:${clientIp(req.headers)}`, 30)) {
    return NextResponse.json({ ok: false, error: "Demasiadas solicitudes." }, { status: 429 });
  }
  const secret = getAppSecret();
  if (!secret) {
    return NextResponse.json(
      { ok: false, code: "META_NOT_CONFIGURED", error: "Falta META_APP_SECRET en el servidor." },
      { status: 503 }
    );
  }

  const raw = await req.text();
  if (raw.length > 8192) return NextResponse.json({ ok: false, error: "Cuerpo demasiado grande." }, { status: 413 });
  const signed = new URLSearchParams(raw).get("signed_request") ?? "";
  const payload = parseSignedRequest(signed, secret);
  if (!payload) return NextResponse.json({ ok: false, error: "Solicitud no valida." }, { status: 400 });

  try {
    const code = await recordDeletionRequest(payload.userId);
    return NextResponse.json({ url: `${publicBaseUrl(req)}/eliminacion-de-datos?codigo=${code}`, confirmation_code: code });
  } catch (error) {
    console.error("[meta-data-deletion]", error instanceof Error ? error.message : error);
    await reportError(error, { source: "api", route: "/api/meta/data-deletion", status: 500 });
    return NextResponse.json({ ok: false, error: "No se pudo registrar la solicitud." }, { status: 500 });
  }
}
