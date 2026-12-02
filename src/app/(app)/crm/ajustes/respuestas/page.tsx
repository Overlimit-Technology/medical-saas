import { redirect } from "next/navigation";
import { hasPermission } from "@/lib/permissions";
import { requireClinicSession } from "@/server/auth/requireSession";
import RespuestasAutomaticas from "@/presentation/crm/ajustes/RespuestasAutomaticas";

export const metadata = { title: "Respuestas automáticas · CRM · Zensya" };

/** Respuestas automáticas de la bandeja (palabras clave y horario). Solo administración. */
export default async function RespuestasPage() {
  const session = await requireClinicSession();
  const admin = session.role === "ADMIN" || session.isSuperAdmin;
  if (!admin || !hasPermission(session.role, session.permissions, "CHAT", session.isSuperAdmin)) redirect("/sin-acceso");
  return <RespuestasAutomaticas />;
}
