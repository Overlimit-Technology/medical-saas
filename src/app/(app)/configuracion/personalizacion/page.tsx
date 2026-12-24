import { redirect } from "next/navigation";
import ClinicSettings from "@/presentation/settings/pages/ClinicSettings";
import { requireClinicSession } from "@/server/auth/requireSession";

export const metadata = { title: "Nombre, logo y colores · Zensya" };

/** Cómo se ve la clínica y sus datos. Solo administración. */
export default async function PersonalizacionPage() {
  const session = await requireClinicSession();
  if (session.role !== "ADMIN" && !session.isSuperAdmin) redirect("/sin-acceso");
  return <ClinicSettings />;
}
