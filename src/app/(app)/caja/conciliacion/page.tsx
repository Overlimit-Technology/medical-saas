import { redirect } from "next/navigation";
import { canUseCaja } from "@/lib/navigation";
import { requireClinicSession } from "@/server/auth/requireSession";
import Reconciliation from "@/presentation/caja/Reconciliation";

export const metadata = { title: "Comparar con el banco · Caja · Zensya" };
export const dynamic = "force-dynamic";

/** 3.4 · Caja › Conciliación: cartola de las máquinas de bancos sin convenio contra lo anotado en caja. */
export default async function ConciliacionPage() {
  const session = await requireClinicSession();
  if (!canUseCaja(session)) redirect("/sin-acceso");
  return <Reconciliation />;
}
