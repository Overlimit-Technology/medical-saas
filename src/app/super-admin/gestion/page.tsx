import { redirect } from "next/navigation";
import GestionResumen from "@/presentation/superadmin/gestion/GestionResumen";
import { requireAuthSession } from "@/server/auth/requireSession";

export const dynamic = "force-dynamic";

// Resumen de la gestion comercial: alertas, indicadores reales, MRR, estados, "Requiere accion" e IA del mes.
// Los datos vienen de /api/super-admin/gestion/resumen, que ademas sincroniza los cobros del periodo.
export default async function SuperAdminGestionResumenPage() {
  const session = await requireAuthSession();
  if (!session.isSuperAdmin) {
    redirect("/inicio");
  }
  return <GestionResumen />;
}
