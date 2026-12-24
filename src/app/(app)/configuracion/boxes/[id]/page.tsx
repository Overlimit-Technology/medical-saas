import { redirect } from "next/navigation";

/** La ficha de un box ya no existe: todo se cambia en la lista. */
export default function BoxDetailPage() {
  redirect("/configuracion/boxes");
}
