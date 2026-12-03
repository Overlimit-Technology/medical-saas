import { notFound, redirect } from "next/navigation";
import { hasPermission } from "@/lib/permissions";
import { requireClinicSession } from "@/server/auth/requireSession";
import AjustesCrm from "@/presentation/crm/ajustes/AjustesCrm";
import { isCrmSettingsSection } from "@/presentation/crm/ajustes/secciones";

export const metadata = { title: "Ajustes · CRM · Zensya" };

/** Una sección de Ajustes del CRM (D-185). Solo administración. */
export default async function AjustesCrmSeccionPage({ params }: { params: { seccion: string } }) {
  if (!isCrmSettingsSection(params.seccion)) notFound();
  const session = await requireClinicSession();
  const admin = session.role === "ADMIN" || session.isSuperAdmin;
  if (!admin || !hasPermission(session.role, session.permissions, "LEADS", session.isSuperAdmin)) redirect("/sin-acceso");
  return <AjustesCrm seccion={params.seccion} storageKey={`zs-crm-ajustes:${session.userId}`} />;
}
