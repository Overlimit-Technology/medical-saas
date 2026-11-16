import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { hasPermission, normalizePermissions } from "@/lib/permissions";
import Inicio from "@/presentation/inicio/Inicio";
import CustomDashboard from "@/presentation/dashboard/custom/CustomDashboard";
import ReceptionPanel from "@/presentation/recepcion/ReceptionPanel";
import { readMgSession } from "@/server/auth/mgSession";

export const dynamic = "force-dynamic";

// Administrador: su panel de métricas personalizable.
// Recepción (agenda sin ser Profesional): centro de operaciones con widgets.
// Profesional, finanzas y comercial: su Inicio del día.
export default async function InicioPage() {
  const session = await readMgSession(cookies().get("mg_session")?.value);
  if (session?.role === "ADMIN") return <CustomDashboard />;
  if (session?.userId && session.role !== "DOCTOR") {
    // Rol y permisos frescos de la base (la cookie puede estar atrasada tras un cambio de perfil).
    const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { role: true, permissions: true, profile: { select: { firstName: true } } } });
    if (user && user.role !== "DOCTOR" && user.role !== "ADMIN" && hasPermission(user.role, normalizePermissions(user.permissions), "AGENDA", false)) {
      return <ReceptionPanel firstName={user.profile?.firstName ?? undefined} />;
    }
  }
  return <Inicio />;
}
