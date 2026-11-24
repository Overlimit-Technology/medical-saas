import { redirect } from "next/navigation";
import BillingBoard from "@/presentation/superadmin/gestion/BillingBoard";
import { isBillingFilter } from "@/presentation/superadmin/gestion/labels";
import { requireAuthSession } from "@/server/auth/requireSession";

export const dynamic = "force-dynamic";

// Cobranza: cobros de suscripcion de cada cliente (la clinica le paga a Zensya; no son pagos de pacientes).
// Los datos vienen de /api/super-admin/billing/charges, que antes sincroniza los cobros del periodo (idempotente).
export default async function SuperAdminCobranzaPage({ searchParams }: { searchParams: { filtro?: string; q?: string } }) {
  const session = await requireAuthSession();
  if (!session.isSuperAdmin) {
    redirect("/inicio");
  }
  const filtro = isBillingFilter(searchParams.filtro) ? searchParams.filtro : "todos";
  const q = typeof searchParams.q === "string" ? searchParams.q.slice(0, 120) : "";
  return <BillingBoard initialFilter={filtro} initialQuery={q} />;
}
