import type { Prisma, UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { enforceLegalMinimum, HOME_VARIANTS, type HomeVariant } from "@/lib/profiles";
import { NAV_MODULES } from "@/lib/navigation";
import { AuditService } from "@/server/audit/AuditService";

/**
 * Perfiles personalizados (sesión 8). Solo el Administrador los crea, edita y asigna (D-28).
 * Todo se limita a la sede activa. Al asignar un perfil se copian su rol y permisos al usuario;
 * al editarlo, se actualiza a todos los que lo tienen. La ficha clínica nunca se da a un rol que no
 * sea Profesional de salud (enforceLegalMinimum), aunque se pida.
 */

type AdminSession = { userId: string; role: string; isSuperAdmin: boolean; clinicId: string };

const isAdmin = (s: AdminSession) => s.role === "ADMIN" || s.isSuperAdmin === true;
const requireAdmin = (s: AdminSession) => {
  if (!isAdmin(s)) throw new Error("Acceso denegado.");
};
const audit = (event: string, s: AdminSession, detail: string) =>
  AuditService.log(event, s.userId, `clinic=${s.clinicId} ${detail}`).catch((e) => console.error("[audit]", e));

export type ProfileInput = {
  name: string;
  description?: string | null;
  baseRole: "SECRETARY" | "DOCTOR";
  permissions: string[];
  homeVariant: string;
  hiddenModules?: string[];
  template?: string | null;
  answers?: Prisma.InputJsonValue | null;
};

function clean(input: ProfileInput) {
  const name = input.name.trim();
  if (!name) throw new Error("Ponle un nombre al cargo, por ejemplo \"Contador\".");
  if (name.length > 60) throw new Error("El nombre del cargo es muy largo (máximo 60 caracteres).");
  if (input.baseRole !== "SECRETARY" && input.baseRole !== "DOCTOR") throw new Error("Rol base inválido.");
  const homeVariant = (Object.keys(HOME_VARIANTS) as HomeVariant[]).includes(input.homeVariant as HomeVariant) ? input.homeVariant : "recepcion";
  const hidden = Array.from(new Set((input.hiddenModules ?? []).filter((k) => k !== "inicio" && k !== "crmInicio" && NAV_MODULES.some((m) => m.key === k))));
  return {
    name,
    description: input.description?.trim() || null,
    baseRole: input.baseRole as UserRole,
    permissions: enforceLegalMinimum(input.baseRole, input.permissions),
    homeVariant,
    hiddenModules: hidden,
  };
}

const personName = (u: { email: string; profile: { firstName: string; lastName: string } | null }) =>
  u.profile ? `${u.profile.firstName} ${u.profile.lastName}`.trim() : u.email;

export class PerfilesService {
  static async list(s: AdminSession) {
    requireAdmin(s);
    const [profiles, members] = await Promise.all([
      prisma.accessProfile.findMany({
        where: { clinicId: s.clinicId },
        orderBy: { name: "asc" },
        include: { users: { select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } } },
      }),
      prisma.clinicMembership.findMany({
        where: { clinicId: s.clinicId, status: "ACTIVE" },
        select: { user: { select: { id: true, email: true, role: true, isSuperAdmin: true, accessProfileId: true, profile: { select: { firstName: true, lastName: true } } } } },
      }),
    ]);
    const memberIds = new Set(members.map((m) => m.user.id));
    return {
      profiles: profiles.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        baseRole: p.baseRole,
        permissions: p.permissions,
        homeVariant: p.homeVariant,
        hiddenModules: p.hiddenModules,
        template: p.template,
        // Solo las personas de esta sede (un usuario puede estar en varias).
        people: p.users.filter((u) => memberIds.has(u.id)).map((u) => ({ id: u.id, name: personName(u) })),
      })),
      team: members
        .map((m) => ({ id: m.user.id, name: personName(m.user), role: m.user.role, isSuperAdmin: m.user.isSuperAdmin, accessProfileId: m.user.accessProfileId }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  static async create(s: AdminSession, input: ProfileInput) {
    requireAdmin(s);
    const data = clean(input);
    const exists = await prisma.accessProfile.findFirst({ where: { clinicId: s.clinicId, name: data.name } });
    if (exists) throw new Error(`Ya existe un perfil "${data.name}" en esta sede.`);
    const p = await prisma.accessProfile.create({
      data: { ...data, clinicId: s.clinicId, template: input.template ?? null, answers: input.answers ?? undefined, createdById: s.userId },
    });
    await audit("profile.create", s, `perfil=${p.id} permisos=${p.permissions.join(",")}`);
    return p;
  }

  static async update(s: AdminSession, id: string, input: ProfileInput) {
    requireAdmin(s);
    const current = await prisma.accessProfile.findFirst({ where: { id, clinicId: s.clinicId } });
    if (!current) throw new Error("Perfil no encontrado.");
    const data = clean(input);
    if (data.name !== current.name && (await prisma.accessProfile.findFirst({ where: { clinicId: s.clinicId, name: data.name } }))) {
      throw new Error(`Ya existe un perfil "${data.name}" en esta sede.`);
    }
    const p = await prisma.$transaction(async (tx) => {
      const updated = await tx.accessProfile.update({ where: { id }, data: { ...data, answers: input.answers ?? undefined } });
      // Quienes tienen el perfil reciben los cambios al tiro (la sesión lee los permisos de la base).
      await tx.user.updateMany({ where: { accessProfileId: id, isSuperAdmin: false, role: { not: "ADMIN" } }, data: { role: data.baseRole, permissions: data.permissions } });
      return updated;
    });
    await audit("profile.update", s, `perfil=${id} permisos=${p.permissions.join(",")}`);
    return p;
  }

  static async remove(s: AdminSession, id: string) {
    requireAdmin(s);
    const current = await prisma.accessProfile.findFirst({ where: { id, clinicId: s.clinicId } });
    if (!current) throw new Error("Perfil no encontrado.");
    // Las personas conservan sus permisos actuales; solo dejan de estar ligadas al perfil.
    await prisma.accessProfile.delete({ where: { id } });
    await audit("profile.delete", s, `perfil=${id}`);
  }

  /** Asigna (o quita, con profileId null) el perfil a una persona del equipo de esta sede. */
  static async assign(s: AdminSession, userId: string, profileId: string | null) {
    requireAdmin(s);
    if (userId === s.userId) throw new Error("No puedes cambiar tu propio perfil.");
    const member = await prisma.clinicMembership.findFirst({
      where: { userId, clinicId: s.clinicId, status: "ACTIVE" },
      select: { user: { select: { role: true, isSuperAdmin: true } } },
    });
    if (!member) throw new Error("Esa persona no es del equipo de esta sede.");
    if (member.user.role === "ADMIN" || member.user.isSuperAdmin) {
      throw new Error("Un Administrador ya tiene todos los permisos: no se le asigna un perfil.");
    }
    if (!profileId) {
      await prisma.user.update({ where: { id: userId }, data: { accessProfileId: null } });
      await audit("profile.unassign", s, `usuario=${userId}`);
      return;
    }
    const p = await prisma.accessProfile.findFirst({ where: { id: profileId, clinicId: s.clinicId } });
    if (!p) throw new Error("Perfil no encontrado.");
    await prisma.user.update({ where: { id: userId }, data: { accessProfileId: p.id, role: p.baseRole, permissions: p.permissions } });
    await audit("profile.assign", s, `usuario=${userId} perfil=${p.id}`);
  }
}
