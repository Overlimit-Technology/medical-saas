import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { requirePortalApi } from "@/server/portal/PortalService";
import { portalErrorResponse, tooMany } from "@/server/portal/apiResponse";
import { createOnlinePayment, PaymentError } from "@/server/payments/PaymentService";
import { debtPaymentKey } from "@/lib/payments/rules";

export const dynamic = "force-dynamic";

/** 3.2 · «Pagar» una deuda desde el portal: abre el checkout del proveedor de la clínica por el saldo de la cuenta. */
export async function POST(req: Request, props: { params: Promise<{ slug: string; saleId: string }> }) {
  const params = await props.params;
  try {
    if (await isPublicRateLimited(req, "book")) return tooMany();
    const ctx = await requirePortalApi(params.slug);
    const sale = await prisma.sale.findFirst({
      where: { id: params.saleId, clinicId: ctx.clinic.clinicId, patientId: ctx.patient.id, status: { in: ["OPEN", "PARTIAL"] } },
      select: { id: true, number: true, balance: true },
    });
    if (!sale || sale.balance <= 0) return NextResponse.json({ ok: false, error: "Esta cuenta ya no tiene saldo pendiente." }, { status: 404 });
    // Un pago pendiente reciente por el mismo saldo se reutiliza (doble clic, volver atrás).
    const open = await prisma.payment.findFirst({
      where: { saleId: sale.id, status: "PENDING", amount: sale.balance, checkoutUrl: { not: null }, createdAt: { gt: new Date(Date.now() - 30 * 60_000) } },
      orderBy: { createdAt: "desc" },
    });
    const payment =
      open ??
      (await createOnlinePayment({
        clinicId: ctx.clinic.clinicId,
        purpose: "DEBT",
        amount: sale.balance,
        title: `${ctx.clinic.name} · cuenta N° ${sale.number}`,
        saleId: sale.id,
        patientId: ctx.patient.id,
        payerEmail: ctx.patient.email,
        returnPath: `/portal/${params.slug}/pagos`,
        idempotencyKey: debtPaymentKey(sale.id, sale.balance, new Date()),
      }));
    if (!payment.checkoutUrl || payment.status !== "PENDING") return NextResponse.json({ ok: false, error: "No pudimos abrir el pago. Intenta de nuevo en unos minutos." }, { status: 409 });
    return NextResponse.json({ ok: true, checkoutUrl: payment.checkoutUrl });
  } catch (error) {
    if (error instanceof PaymentError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return portalErrorResponse(error, "No pudimos abrir el pago.");
  }
}
