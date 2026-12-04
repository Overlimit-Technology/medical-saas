import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { canUseCaja } from "@/lib/navigation";
import { BudgetService } from "@/server/budgets/BudgetService";
import { budgetFail } from "@/server/budgets/budgetsHttp";

export const dynamic = "force-dynamic";

/** GC08 · GET /api/caja/presupuestos -> presupuestos aceptados con etapas por cobrar. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    if (!canUseCaja(session)) throw new Error("Acceso denegado.");
    return NextResponse.json({ ok: true, data: await BudgetService.pendingForCaja(session.clinicId) });
  } catch (error) {
    return budgetFail(error, "No se pudieron cargar los presupuestos.");
  }
}
