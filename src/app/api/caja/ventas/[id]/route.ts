import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { addPayments, getSale, refundSale, voidSale } from "@/server/cash/CashService";
import { cashError } from "@/server/cash/http";
import { saleActionSchema } from "../schemas";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, data: await getSale(session, params.id) });
  } catch (error) {
    return cashError(error, "No se pudo abrir el cobro.");
  }
}

/** POST {action: pay | void | refund} */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "CAJA", "edit");
    const parsed = saleActionSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Revisa los datos." }, { status: 400 });
    const d = parsed.data;
    if (d.action === "pay") {
      const { sale, change } = await addPayments(session, { saleId: params.id, payments: d.payments });
      return NextResponse.json({ ok: true, data: { sale: { id: sale.id, number: sale.number, total: sale.total, balance: sale.balance, status: sale.status }, change } });
    }
    if (d.action === "void") await voidSale(session, { saleId: params.id, reason: d.reason, authorization: d.authorization });
    else await refundSale(session, { saleId: params.id, amount: d.amount, method: d.method, reason: d.reason, authorization: d.authorization });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return cashError(error, "No se pudo completar.");
  }
}
