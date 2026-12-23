import { redirect } from "next/navigation";
import { canUseCaja } from "@/lib/navigation";
import { requireClinicSession } from "@/server/auth/requireSession";
import OnlinePayments from "@/presentation/payments/OnlinePayments";

export const metadata = { title: "Pagos por internet · Caja · Zensya" };
export const dynamic = "force-dynamic";

/** 3.3 · Caja › Pagos en línea: pagos, devoluciones (solo ADMIN) y alertas de duplicados. */
export default async function PagosEnLineaPage() {
  const session = await requireClinicSession();
  if (!canUseCaja(session)) redirect("/sin-acceso");
  return <OnlinePayments />;
}
