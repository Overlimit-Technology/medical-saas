import { redirect } from "next/navigation";
import NewClientForm from "@/presentation/superadmin/gestion/NewClientForm";
import { requireAuthSession } from "@/server/auth/requireSession";

export const dynamic = "force-dynamic";

// Crear cliente: clinica + administrador inicial + plan + prueba gratuita (+ correo de bienvenida).
export default async function SuperAdminNuevoClientePage() {
  const session = await requireAuthSession();
  if (!session.isSuperAdmin) {
    redirect("/inicio");
  }
  return <NewClientForm />;
}
