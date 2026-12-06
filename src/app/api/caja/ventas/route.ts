import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { addPayments, createSale, myOpenShift, CashError } from "@/server/cash/CashService";
import { cashError } from "@/server/cash/http";
import { saleSchema } from "./schemas";

/** POST /api/caja/ventas -> crea un cobro (ítems, descuentos) y, si vienen, registra sus pagos. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "CAJA", "create");
    const parsed = saleSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Revisa los datos del cobro." }, { status: 400 });
    // Sin caja abierta no se crea nada: así no quedan cobros huérfanos.
    if (!(await myOpenShift(session))) throw new CashError("No hay una caja abierta. Abre la caja para cobrar.", "NO_SHIFT");
    const { payments, ...input } = parsed.data;
    const sale = await createSale(session, input);
    let change = 0;
    let final = { id: sale.id, number: sale.number, total: sale.total, balance: sale.balance, status: sale.status };
    if (payments?.length) {
      const paid = await addPayments(session, { saleId: sale.id, payments });
      change = paid.change;
      final = { id: paid.sale.id, number: paid.sale.number, total: paid.sale.total, balance: paid.sale.balance, status: paid.sale.status };
    }
    return NextResponse.json({ ok: true, data: { sale: { ...final, agreementAmount: sale.agreementAmount }, change, warnings: sale.warnings } }, { status: 201 });
  } catch (error) {
    return cashError(error, "No se pudo registrar el cobro.");
  }
}
