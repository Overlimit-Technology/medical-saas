import { redirect } from "next/navigation";
import { hasPermission } from "@/lib/permissions";
import { requireClinicSession } from "@/server/auth/requireSession";
import LeadAdsSettings from "@/presentation/crm/ajustes/LeadAdsSettings";

export const metadata = { title: "Lead Ads de Meta · CRM · Zensya" };

/** 2.7 · Formularios de Lead Ads: a qué embudo, etapa y responsable llega cada uno. Solo administración. */
export default async function LeadAdsPage() {
  const session = await requireClinicSession();
  const admin = session.role === "ADMIN" || session.isSuperAdmin;
  if (!admin || !hasPermission(session.role, session.permissions, "LEADS", session.isSuperAdmin)) redirect("/sin-acceso");
  return <LeadAdsSettings />;
}
