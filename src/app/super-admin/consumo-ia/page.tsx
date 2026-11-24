import { redirect } from "next/navigation";
import AiUsageBoard from "@/presentation/superadmin/gestion/AiUsageBoard";
import { requireAuthSession } from "@/server/auth/requireSession";

export const dynamic = "force-dynamic";

// Consumo de IA de los clientes (?month=AAAA-MM): tokens por dia, funcion y cliente, cuotas y regla global.
export default async function SuperAdminConsumoIaPage({ searchParams }: { searchParams: { month?: string } }) {
  const session = await requireAuthSession();
  if (!session.isSuperAdmin) {
    redirect("/inicio");
  }
  const month = typeof searchParams.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(searchParams.month) ? searchParams.month : null;
  return <AiUsageBoard initialMonth={month} />;
}
