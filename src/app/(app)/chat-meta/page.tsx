import { redirect } from "next/navigation";

// La bandeja Meta anterior se reemplazo por la bandeja unificada de mensajes.
export default function ChatMetaPage() {
  redirect("/mensajes");
}
