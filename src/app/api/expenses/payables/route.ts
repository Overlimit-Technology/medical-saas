import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { listPayables } from "@/server/expenses/ExpensesService";
import { expenseFail } from "@/server/expenses/expensesHttp";

export const dynamic = "force-dynamic";

/** GC02 · GET: cuentas por pagar con su vencimiento (vencidas, hoy, por vencer). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    const data = await listPayables(session);
    return NextResponse.json({ ok: true, data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return expenseFail(error, "No se pudieron cargar las cuentas por pagar.");
  }
}
