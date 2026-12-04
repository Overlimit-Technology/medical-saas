import { NextResponse } from "next/server";
import { WebChatError, WebChatService } from "./WebChatService";

// Utilidades de las rutas públicas /api/public/webchat/[key]/*. El token del visitante viaja en una
// cabecera (no en la URL, para que no quede en registros de acceso).

export const TOKEN_HEADER = "x-webchat-token";

export const noStore = { "Cache-Control": "no-store" };

export function unavailable() {
  return NextResponse.json({ ok: false, error: "El chat no está disponible." }, { status: 404, headers: noStore });
}

export function limited() {
  return NextResponse.json({ ok: false, error: "Vas muy rápido. Espera un momento e intenta de nuevo." }, { status: 429, headers: noStore });
}

export async function visitorOf(req: Request, key: string) {
  const config = await WebChatService.publicConfig(key);
  if (!config) return { config: null, visitor: null } as const;
  const visitor = await WebChatService.visitorFromToken(config.clinicId, req.headers.get(TOKEN_HEADER));
  return { config, visitor } as const;
}

export function publicFail(error: unknown) {
  if (error instanceof WebChatError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status, headers: noStore });
  console.error("[webchat]", error instanceof Error ? error.message : error);
  return NextResponse.json({ ok: false, error: "No pudimos enviar tu mensaje. Intenta de nuevo en un momento." }, { status: 503, headers: noStore });
}
