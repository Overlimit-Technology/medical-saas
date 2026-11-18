import { redirect } from "next/navigation";

// El CRM de ventas anterior (pipeline, dashboard, actividades, contactos) ya no se muestra:
// el CRM es ahora la bandeja de mensajes de Meta. El código se conserva por si se reutiliza.
export default function CrmPage() {
  redirect("/mensajes");
}
