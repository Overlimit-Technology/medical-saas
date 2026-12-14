import { NextResponse } from "next/server";
import { z } from "zod";
import { handleProviderResult, validWebhookSignature } from "@/server/pos/PosService";
import { reportError } from "@/server/monitoring/errorMonitor";

const schema = z.object({
  providerId: z.string().min(1).max(120),
  eventId: z.string().min(1).max(120),
  status: z.enum(["APPROVED", "REJECTED", "CANCELLED", "ERROR"]),
  message: z.string().max(300).optional(),
  authCode: z.string().max(40).optional(),
  last4: z.string().regex(/^\d{4}$/).optional(),
  cardType: z.enum(["DEBIT", "CREDIT"]).optional(),
});

/**
 * POST /api/pos/webhook -> resultado que envía el proveedor POS.
 * Exige la firma HMAC-SHA256 del cuerpo (cabecera x-pos-signature, secreto POS_WEBHOOK_SECRET).
 * Formato genérico: se adapta al del proveedor real cuando esté definido.
 * Siempre responde 200 a un evento válido, aunque sea repetido (el proveedor no debe reintentar).
 */
export async function POST(req: Request) {
  const body = await req.text();
  if (!validWebhookSignature(body, req.headers.get("x-pos-signature"))) {
    return NextResponse.json({ ok: false, error: "Firma inválida." }, { status: 401 });
  }
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return NextResponse.json({ ok: false, error: "Cuerpo inválido." }, { status: 400 });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Evento inválido." }, { status: 400 });
  try {
    const result = await handleProviderResult(parsed.data, "WEBHOOK");
    return NextResponse.json({ ok: true, duplicate: "duplicate" in result ? result.duplicate : false });
  } catch (error) {
    console.error("[pos webhook]", error);
    await reportError(error, { source: "api", route: "/api/pos/webhook", status: 500 });
    return NextResponse.json({ ok: false, error: "Error al procesar." }, { status: 500 });
  }
}
