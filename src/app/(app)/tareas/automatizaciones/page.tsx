import { redirect } from "next/navigation";
import { requireClinicSession } from "@/server/auth/requireSession";
import AppointmentAutomations from "@/presentation/tareas/AppointmentAutomations";

export const metadata = { title: "Automatizaciones de citas · Tareas · Zensya" };

/** OP01 · Automatizaciones de citas (reglas y su registro). Solo administración. */
export default async function AutomatizacionesCitasPage() {
  const session = await requireClinicSession();
  if (session.role !== "ADMIN" && !session.isSuperAdmin) redirect("/sin-acceso");
  return <AppointmentAutomations />;
}
