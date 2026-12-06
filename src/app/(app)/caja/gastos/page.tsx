import { redirect } from "next/navigation";
import { requireClinicSession } from "@/server/auth/requireSession";
import { canSeeExpenses } from "@/server/expenses/ExpensesService";
import Expenses from "@/presentation/expenses/Expenses";

export const metadata = { title: "Pagos y gastos · Zensya" };
export const dynamic = "force-dynamic";

/** GC02 · Caja › Gastos. Administración registra y paga; quien ve Reportes consulta. */
export default async function GastosPage() {
  const session = await requireClinicSession();
  if (!canSeeExpenses(session)) redirect("/sin-acceso");
  return <Expenses isAdmin={session.role === "ADMIN" || session.isSuperAdmin === true} />;
}
