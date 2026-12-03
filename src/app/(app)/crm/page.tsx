import { hasPermission } from "@/lib/permissions";
import { requireClinicSession } from "@/server/auth/requireSession";
import CrmHub from "@/presentation/crm/CrmHub";
import CustomDashboard from "@/presentation/dashboard/custom/CustomDashboard";

export const dynamic = "force-dynamic";

/**
 * Inicio del CRM: el panel de widgets editable (mismo motor que la Vista general de Clínica), guardado
 * por persona y sede. Quien entra al CRM sin Interesados (por ejemplo, solo Mensajes) ve el inicio simple.
 */
export default async function CrmPage() {
  const session = await requireClinicSession();
  const panel = session.role === "ADMIN" || session.isSuperAdmin || hasPermission(session.role, session.permissions, "LEADS", session.isSuperAdmin);
  return panel ? <CustomDashboard scope="crm" /> : <CrmHub />;
}
