import { redirect } from "next/navigation";

/** Las tareas automáticas viven en Automatizaciones (una sola copia). Esta ruta solo redirige. */
export default function ReglasTareasPage() {
  redirect("/crm/automatizaciones#tareas-automaticas");
}
