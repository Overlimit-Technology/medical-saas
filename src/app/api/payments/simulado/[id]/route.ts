import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { applyRemotePayment } from "@/server/payments/PaymentService";
import { simulatedAllowed } from "@/server/payments/connections";
import { simulateOnlineResult } from "@/server/payments/providers/simulated";

export const dynamic = "force-dynamic";

/** 3.1 · Modo de prueba: aprobar o rechazar un pago simulado. Nunca existe en producción. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  if (!simulatedAllowed()) return NextResponse.json({ ok: false, error: "No disponible." }, { status: 404 });
  const parsed = z.object({ approve: z.boolean() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
  const payment = await prisma.payment.findUnique({ where: { id: params.id } });
  if (!payment || !["simulado", "klap"].includes(payment.provider)) return NextResponse.json({ ok: false, error: "Pago no encontrado." }, { status: 404 });
  const remote = simulateOnlineResult({ reference: payment.id, amount: payment.amount, approve: parsed.data.approve });
  await applyRemotePayment(payment.provider, payment.clinicId, remote, "SIMULATED");
  return NextResponse.json({ ok: true, next: `/pago/retorno/${payment.id}?volver=${encodeURIComponent(payment.returnUrl ?? "/")}` });
}
