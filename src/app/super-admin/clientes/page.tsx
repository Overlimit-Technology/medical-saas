import { redirect } from "next/navigation";
import ClientsList from "@/presentation/superadmin/gestion/ClientsList";
import { isClientFilter } from "@/presentation/superadmin/gestion/labels";
import { requireAuthSession } from "@/server/auth/requireSession";

export const dynamic = "force-dynamic";

// Clientes (clinicas que le pagan a Zensya): listado con busqueda, filtros por estado y paginacion.
// Los datos los trae el componente desde /api/super-admin/clinics/search, que ademas sincroniza los cobros del periodo.
export default async function SuperAdminClientesPage({
  searchParams,
}: {
  searchParams: { q?: string; estado?: string; page?: string };
}) {
  const session = await requireAuthSession();
  if (!session.isSuperAdmin) {
    redirect("/inicio");
  }

  const estado = isClientFilter(searchParams.estado) ? searchParams.estado : "todos";
  const page = Math.max(1, Math.floor(Number(searchParams.page) || 1));
  const q = typeof searchParams.q === "string" ? searchParams.q.slice(0, 120) : "";

  return <ClientsList initialQuery={q} initialFilter={estado} initialPage={page} />;
}
