import { redirect } from "next/navigation";

/** Las tareas que se crean solas viven en Tareas (una sola copia). Esta ruta solo redirige. */
export default function ReglasTareasPage() {
  redirect("/tareas/automatizaciones");
}
