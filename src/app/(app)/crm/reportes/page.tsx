import { redirect } from "next/navigation";
import { hasPermission } from "@/lib/permissions";
import { requireClinicSession } from "@/server/auth/requireSession";
import { ReportsService } from "@/server/crm/ReportsService";
import Reportes from "@/presentation/crm/reportes/Reportes";

export const metadata = { title: "Reportes · CRM · Zensya" };

/** Reportes del CRM (D-184): embudo, audiencia y llamadas. */
export default async function ReportesPage() {
  const session = await requireClinicSession();
  if (!hasPermission(session.role, session.permissions, "LEADS", session.isSuperAdmin)) redirect("/sin-acceso");
  const [calls, audience] = await Promise.all([ReportsService.calls(session, 30), ReportsService.audience(session, 12)]);
  return <Reportes calls={calls} audience={audience} />;
}
