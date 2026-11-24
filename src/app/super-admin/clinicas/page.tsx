import { redirect } from "next/navigation";

// La antigua lista de Clinicas (que inferia el plan) se reemplazo por Clientes, con datos reales.
// El componente SuperAdminClinics queda sin uso en v1, pero no se borra.
export default function SuperAdminClinicasPage() {
  redirect("/super-admin/clientes");
}
