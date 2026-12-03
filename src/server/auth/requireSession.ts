import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { readMgSession } from "@/server/auth/mgSession";
import { readMgClinic } from "@/server/clinics/mgClinic";

export type SessionContext = {
  userId: string;
  role: string;
  isSuperAdmin: boolean;
  permissions: string[];
  /** Acciones por módulo (ver, crear, editar, eliminar, exportar). null = todas las de los módulos concedidos. */
  actions: unknown;
  clinicId: string;
};

export async function requireAuthSession() {
  const sessionCookie = cookies().get("mg_session")?.value;
  const session = await readMgSession(sessionCookie);
  if (!session) {
    throw new Error("No autorizado.");
  }
  return session;
}

/**
 * Sesión 8: el rol y los permisos se leen de la base en cada pedido (no de la cookie), para que un
 * cambio de perfil o de permisos rija al tiro y una cuenta suspendida deje de operar.
 */
async function freshUser(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, permissions: true, actions: true, isSuperAdmin: true, status: true } });
  if (!user || user.status !== "ACTIVE") throw new Error("No autorizado.");
  return user;
}

export async function requireClinicSession(): Promise<SessionContext> {
  const session = await requireAuthSession();
  if (session.mustChangePassword) {
    throw new Error("Debes cambiar tu contrasena.");
  }

  const clinicCookie = cookies().get("mg_clinic")?.value;
  const clinic = await readMgClinic(clinicCookie);
  if (clinic && clinic.userId === session.userId) {
    // Una sede suspendida o cancelada por el super admin deja de operar aunque la cookie siga vigente.
    // El super admin no se bloquea: necesita poder reactivarla.
    // Sede y usuario se consultan en paralelo: esto corre en cada llamada a la API.
    const [current, fresh] = await Promise.all([
      session.isSuperAdmin !== true
        ? prisma.clinic.findUnique({ where: { id: clinic.clinicId }, select: { isActive: true } })
        : Promise.resolve({ isActive: true }),
      freshUser(session.userId),
    ]);
    if (!current || !current.isActive) {
      throw new Error("La sede esta suspendida. Contacta a soporte.");
    }
    return {
      userId: session.userId,
      role: fresh.role,
      isSuperAdmin: fresh.isSuperAdmin === true,
      permissions: fresh.permissions ?? [],
      actions: fresh.actions ?? null,
      clinicId: clinic.clinicId,
    };
  }

  if (session.isSuperAdmin === true) {
    const fallbackMembership = await prisma.clinicMembership.findFirst({
      where: {
        userId: session.userId,
        status: "ACTIVE",
        clinic: { isActive: true },
      },
      orderBy: [{ clinic: { name: "asc" } }, { createdAt: "asc" }],
      select: { clinicId: true },
    });

    if (fallbackMembership?.clinicId) {
      const fresh = await freshUser(session.userId);
      return {
        userId: session.userId,
        role: fresh.role,
        isSuperAdmin: fresh.isSuperAdmin === true,
        permissions: fresh.permissions ?? [],
        actions: fresh.actions ?? null,
        clinicId: fallbackMembership.clinicId,
      };
    }
  }

  throw new Error("Clinica no seleccionada.");
}

export { requireRole } from "./requireRole";
