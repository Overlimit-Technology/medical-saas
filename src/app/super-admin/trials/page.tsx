import { redirect } from "next/navigation";

// La antigua lista de Trials (que suponia una prueba de 30 dias) se reemplazo por Clientes filtrados en prueba.
// El componente SuperAdminTrials queda sin uso en v1, pero no se borra.
export default function SuperAdminTrialsPage() {
  redirect("/super-admin/clientes?estado=prueba");
}
