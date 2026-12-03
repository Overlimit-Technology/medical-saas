import { redirect } from "next/navigation";
import { hasPermission } from "@/lib/permissions";
import { requireClinicSession } from "@/server/auth/requireSession";
import AjustesCrm from "@/presentation/crm/ajustes/AjustesCrm";

export const metadata = { title: "Ajustes · CRM · Zensya" };

/** Ajustes del CRM (D-185). Solo administración. */
export default async function AjustesCrmPage() {
  const session = await requireClinicSession();
  const admin = session.role === "ADMIN" || session.isSuperAdmin;
  if (!admin || !hasPermission(session.role, session.permissions, "LEADS", session.isSuperAdmin)) redirect("/sin-acceso");
  return <AjustesCrm storageKey={"zs-crm-ajustes:" + session.userId} />;
}
