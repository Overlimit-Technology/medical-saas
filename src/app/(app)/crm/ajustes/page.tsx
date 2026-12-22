import { redirect } from "next/navigation";

/** Los ajustes del CRM viven en la Configuración única. Esta ruta solo redirige. */
export default function AjustesCrmPage() {
  redirect("/configuracion");
}
