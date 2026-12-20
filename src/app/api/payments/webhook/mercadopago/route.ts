import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { reportError } from "@/server/monitoring/errorMonitor";
import { applyRemotePayment } from "@/server/payments/PaymentService";
import { providerForConnection } from "@/server/payments/connections";
import { validMercadoPagoSignature } from "@/server/payments/providers/mercadoPago";
import { handleProviderResult } from "@/server/pos/PosService";

export const dynamic = "force-dynamic";

/**
 * 3.1 · Webhook de Mercado Pago (pagos en línea y órdenes de Point).
 * Firma: x-signature con MP_WEBHOOK_SECRET. El aviso solo trae el id: el estado se consulta a Mercado Pago con
 * el token de la sede (?clinic=), así un aviso falso no puede aprobar nada. Responde 200 a avisos repetidos.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const body = (await req.json().catch(() => ({}))) as { type?: string; topic?: string; data?: { id?: string | number } };
  const dataId = url.searchParams.get("data.id") ?? (body.data?.id !== undefined ? String(body.data.id) : null);
  if (!validMercadoPagoSignature({ signature: req.headers.get("x-signature"), requestId: req.headers.get("x-request-id"), dataId, secret: process.env.MP_WEBHOOK_SECRET })) {
    return NextResponse.json({ ok: false, error: "Firma inválida." }, { status: 401 });
  }
  const clinicId = url.searchParams.get("clinic");
  const type = url.searchParams.get("type") ?? body.type ?? body.topic ?? "";
  if (!clinicId || !dataId) return NextResponse.json({ ok: true, ignored: true });
  try {
    const conn = await prisma.paymentConnection.findFirst({ where: { clinicId, provider: "mercadopago", status: "CONNECTED" } });
    if (!conn) return NextResponse.json({ ok: true, ignored: true });
    const provider = await providerForConnection(conn);
    if (type === "payment") {
      const remote = await provider.getPayment(dataId);
      if (!remote) return NextResponse.json({ ok: true, ignored: true });
      const res = await applyRemotePayment("mercadopago", clinicId, remote, "WEBHOOK");
      return NextResponse.json({ ok: true, duplicate: "duplicate" in res ? res.duplicate : false });
    }
    if (type === "order") {
      const result = await provider.terminals()?.status(dataId);
      if (result) await handleProviderResult(result, "WEBHOOK");
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ ok: true, ignored: true });
  } catch (error) {
    await reportError(error, { source: "api", route: "/api/payments/webhook/mercadopago", status: 500 });
    return NextResponse.json({ ok: false, error: "Error al procesar." }, { status: 500 });
  }
}
