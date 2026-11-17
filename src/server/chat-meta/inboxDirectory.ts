import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import type { TeamMember } from "./inboxTypes";

// Datos del equipo que la bandeja necesita de Postgres (acceso a la sede, nombre visible, equipo
// asignable). Esta separado para poder probar la bandeja sin base de datos.

export type InboxDirectory = {
  ensureAccess(clinicId: string, userId: string): Promise<void>;
  userLabel(userId: string): Promise<string>;
  listTeam(clinicId: string): Promise<TeamMember[]>;
};

export function initialsOf(name: string) {
  return (
    name
      .replace(/^(dra?\.|dr\.)\s*/i, "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("") || "?"
  );
}

const ROLE_LABELS: Record<string, string> = { ADMIN: "Administración", SECRETARY: "Secretaría", DOCTOR: "Profesional" };

export const prismaDirectory: InboxDirectory = {
  async ensureAccess(clinicId, userId) {
    const membership = await prisma.clinicMembership.findFirst({
      where: { clinicId, userId, status: "ACTIVE", user: { status: "ACTIVE" } },
      select: { id: true },
    });
    if (!membership) throw new Error("No tienes acceso a la sede actual.");
  },

  async userLabel(userId) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, profile: { select: { firstName: true, lastName: true } } },
    });
    if (!user) return "Equipo ZENSYA";
    const name = `${user.profile?.firstName ?? ""} ${user.profile?.lastName ?? ""}`.trim();
    return name || user.email;
  },

  // Equipo asignable: miembros activos de la sede que pueden ver la bandeja (ADMIN o permiso CHAT_META).
  async listTeam(clinicId) {
    const rows = await prisma.clinicMembership.findMany({
      where: { clinicId, status: "ACTIVE", user: { status: "ACTIVE" } },
      select: {
        user: {
          select: {
            id: true,
            email: true,
            role: true,
            isSuperAdmin: true,
            permissions: true,
            profile: { select: { firstName: true, lastName: true } },
            doctorProfile: { select: { specialty: true } },
          },
        },
      },
      take: 200,
    });
    return rows
      .map((row) => row.user)
      .filter((user) => hasPermission(user.role, user.permissions, "CHAT_META", user.isSuperAdmin === true))
      .map((user) => {
        const name = `${user.profile?.firstName ?? ""} ${user.profile?.lastName ?? ""}`.trim() || user.email;
        const role = user.role === "DOCTOR" ? user.doctorProfile?.specialty?.trim() || ROLE_LABELS.DOCTOR : ROLE_LABELS[user.role] ?? user.role;
        return { id: user.id, name, role, initials: initialsOf(name) };
      })
      .sort((a, b) => a.name.localeCompare(b.name, "es"));
  },
};

let override: InboxDirectory | null = null;

export function setInboxDirectoryForTests(directory: InboxDirectory | null) {
  override = directory;
}

export function getInboxDirectory(): InboxDirectory {
  return override ?? prismaDirectory;
}
