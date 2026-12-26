import { BudgetService } from "@/server/budgets/BudgetService";
import { budgetFail, budgetSession, pdfInline } from "@/server/budgets/budgetsHttp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GC08 · PDF del presupuesto: vista previa del borrador o el que se envió. */
export async function GET(_req: Request, props: { params: Promise<{ budgetId: string }> }) {
  const params = await props.params;
  try {
    const session = await budgetSession("view");
    const { buffer, name } = await BudgetService.file(session, params.budgetId);
    return pdfInline(buffer, name);
  } catch (error) {
    return budgetFail(error, "No se pudo generar el PDF.");
  }
}
