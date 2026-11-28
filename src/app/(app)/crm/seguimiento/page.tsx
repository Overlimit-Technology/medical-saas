import { redirect } from "next/navigation";

// El seguimiento (tareas de contacto en tablero) es una pestaña de Interesados (D-153).
export default function SeguimientoPage() {
  redirect("/crm/interesados?vista=seguimiento");
}
