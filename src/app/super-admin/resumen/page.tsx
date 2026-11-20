import { redirect } from "next/navigation";
import SuperAdminDashboard from "@/presentation/superadmin/SuperAdminDashboard";
import { requireAuthSession } from "@/server/auth/requireSession";

export const dynamic = "force-dynamic";

// Dashboard de la plataforma (el Inicio del super-admin vive en /super-admin)
export default async function SuperAdminResumenPage() {
  const session = await requireAuthSession();
  if (!session.isSuperAdmin) {
    redirect("/inicio");
  }

  return <SuperAdminDashboard />;
}
