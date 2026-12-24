import { redirect } from "next/navigation";

/** «Mi clínica» quedó dentro de Configuración: los enlaces guardados siguen llegando. */
export default function SedePage() {
  redirect("/configuracion/personalizacion");
}
