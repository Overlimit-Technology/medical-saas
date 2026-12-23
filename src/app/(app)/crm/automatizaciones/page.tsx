import { redirect } from "next/navigation";
import { hasPermission } from "@/lib/permissions";
import { requireClinicSession } from "@/server/auth/requireSession";
import { FlowsService } from "@/server/crm/flows/FlowsService";
import { flowEditorRefs } from "@/server/crm/flows/editorRefs";
import Automatizaciones from "@/presentation/crm/automatizaciones/Automatizaciones";

export const metadata = { title: "Automatizaciones · CRM · Zensya" };

/** Automatizaciones (D-172, D-177): flujos del CRM. Solo administración. */
export default async function AutomatizacionesPage() {
  const session = await requireClinicSession();
  const admin = session.role === "ADMIN" || session.isSuperAdmin;
  if (!admin || !hasPermission(session.role, session.permissions, "LEADS", session.isSuperAdmin)) redirect("/sin-acceso");
  const [flows, { refs }] = await Promise.all([FlowsService.list(session), flowEditorRefs(session)]);
  return <Automatizaciones flows={flows} refs={refs} />;
}
