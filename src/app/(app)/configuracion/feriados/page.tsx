import { redirect } from "next/navigation";

/** Los feriados y cierres viven ahora en Días y horario. Se conserva la dirección antigua. */
export default function FeriadosPage() {
  redirect("/configuracion/horario");
}
