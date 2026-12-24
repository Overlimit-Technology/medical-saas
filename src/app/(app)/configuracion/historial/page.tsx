import { redirect } from "next/navigation";
import { requireClinicSession } from "@/server/auth/requireSession";
import HistorySettings from "@/presentation/settings/pages/HistorySettings";

export const metadata = { title: "Historial de actividades · Zensya" };

/** Historial de actividades de la sede: quién hizo qué y cuándo. Solo administración. */
export default async function HistorialPage() {
  const session = await requireClinicSession();
  if (session.role !== "ADMIN" && !session.isSuperAdmin) redirect("/sin-acceso");
  return <HistorySettings />;
}
