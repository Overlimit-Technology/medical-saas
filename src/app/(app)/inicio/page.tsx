import { cookies } from "next/headers";
import Inicio from "@/presentation/inicio/Inicio";
import CustomDashboard from "@/presentation/dashboard/custom/CustomDashboard";
import { readMgSession } from "@/server/auth/mgSession";

export const dynamic = "force-dynamic";

// El Administrador aterriza en su panel personalizable (widgets, gráficos y períodos a elección).
// Los demás cargos ven su Inicio del día (recepción, profesional, finanzas o comercial).
export default async function InicioPage() {
  const session = await readMgSession(cookies().get("mg_session")?.value);
  return session?.role === "ADMIN" ? <CustomDashboard /> : <Inicio />;
}
