import { redirect } from "next/navigation";
import PlansManager from "@/presentation/superadmin/gestion/PlansManager";
import { requireAuthSession } from "@/server/auth/requireSession";

export const dynamic = "force-dynamic";

// Planes: catalogo minimo (nombre, precio mensual, maximo de usuarios, cuota de IA, activo). Sin borrado.
export default async function SuperAdminPlanesPage() {
  const session = await requireAuthSession();
  if (!session.isSuperAdmin) {
    redirect("/inicio");
  }
  return <PlansManager />;
}
