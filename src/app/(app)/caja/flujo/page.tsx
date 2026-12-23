import { redirect } from "next/navigation";
import { requireClinicSession } from "@/server/auth/requireSession";
import { canSeeCashFlow } from "@/server/cashflow/CashFlowService";
import CashFlow from "@/presentation/cashflow/CashFlow";

export const metadata = { title: "Entradas y salidas · Caja · Zensya" };
export const dynamic = "force-dynamic";

/** OP04 · Caja › Flujo. Administración y quien ve Reportes. */
export default async function FlujoPage() {
  const session = await requireClinicSession();
  if (!canSeeCashFlow(session)) redirect("/sin-acceso");
  return <CashFlow />;
}
