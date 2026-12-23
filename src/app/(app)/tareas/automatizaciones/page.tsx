import { redirect } from "next/navigation";
import { requireClinicSession } from "@/server/auth/requireSession";
import AppointmentAutomations from "@/presentation/tareas/AppointmentAutomations";

export const metadata = { title: "Tareas que se crean solas · Zensya" };

/** OP01 · «Tareas que se crean solas»: las listas para usar y las que arma la clínica. Solo administración. */
export default async function AutomatizacionesCitasPage() {
  const session = await requireClinicSession();
  if (session.role !== "ADMIN" && !session.isSuperAdmin) redirect("/sin-acceso");
  return <AppointmentAutomations />;
}
