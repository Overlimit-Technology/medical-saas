import { Prisma } from "@prisma/client";
import { normalizeId } from "@/lib/normalize";
import { prisma } from "@/lib/prisma";
import { AuditService } from "@/server/audit/AuditService";
import { DoctorsService } from "@/server/doctors/DoctorsService";
import { assertCanAddMember } from "@/server/plans/EntitlementsService";

type Actor = { clinicId: string; actorId: string };

export type FormerMember = {
  id: string;
  name: string;
  job: string;
  /** Citas por venir que siguen a su nombre: alguien tiene que tomarlas. */
  upcoming: number;
  nextAppointmentId: string | null;
};

const nameOf = (u: { email: string; profile: { firstName: string; lastName: string } | null }) =>
  (u.profile ? `${u.profile.firstName} ${u.profile.lastName}`.trim() : "") || u.email;

const upcomingOf = (clinicId: string, doctorIds: string[]) =>
  prisma.appointment.findMany({
    where: { clinicId, doctorId: { in: doctorIds }, startAt: { gt: new Date() }, status: { in: ["SCHEDULED", "CONFIRMED"] } },
    select: { id: true, doctorId: true },
    orderBy: { startAt: "asc" },
  });

/**
 * A quién sacó esta sede: quedó sin acceso a ella, o con su ficha de profesional apagada.
 * Una cuenta que suspendió Zensya conserva su sede activa, así que no aparece aquí.
 */
const formerWhere = (clinicId: string): Prisma.UserWhereInput => ({
  isSuperAdmin: false,
  role: { in: ["ADMIN", "DOCTOR", "SECRETARY"] },
  OR: [
    { clinicMemberships: { some: { clinicId, status: "INACTIVE" } } },
    { status: "SUSPENDED", doctorProfile: { is: { isActive: false } }, clinicMemberships: { some: { clinicId } } },
  ],
});

/** Quién entra a la sede: sacar a alguien, devolverle el acceso y qué citas dejó pendientes. */
export class TeamService {
  static async upcoming(clinicId: string, userId: string) {
    return (await upcomingOf(clinicId, [userId])).length;
  }

  static async former(clinicId: string): Promise<FormerMember[]> {
    const users = await prisma.user.findMany({
      where: formerWhere(clinicId),
      select: {
        id: true,
        email: true,
        role: true,
        profile: { select: { firstName: true, lastName: true } },
        doctorProfile: { select: { profession: { select: { name: true } } } },
        accessProfile: { select: { name: true } },
      },
    });
    const pending = await upcomingOf(clinicId, users.map((u) => u.id));
    return users
      .map((u) => {
        const mine = pending.filter((a) => a.doctorId === u.id);
        const job = u.role === "ADMIN" ? "Administración" : u.role === "DOCTOR" ? (u.doctorProfile?.profession?.name ?? "Profesional") : (u.accessProfile?.name ?? "Equipo administrativo");
        return { id: u.id, name: nameOf(u), job, upcoming: mine.length, nextAppointmentId: mine[0]?.id ?? null };
      })
      .sort((a, b) => b.upcoming - a.upcoming || a.name.localeCompare(b.name, "es"));
  }

  /** Alguien que ya estuvo aquí y se quiere agregar de nuevo con el mismo correo o RUT. */
  static async formerWith(clinicId: string, person: { email: string; rut: string }) {
    const rut = normalizeId(person.rut);
    const users = await prisma.user.findMany({
      where: formerWhere(clinicId),
      select: { email: true, profile: { select: { firstName: true, lastName: true, rut: true } }, doctorProfile: { select: { rutNormalized: true } } },
    });
    const found = users.find((u) => u.email.toLowerCase() === person.email.trim().toLowerCase() || u.doctorProfile?.rutNormalized === rut || (u.profile?.rut && normalizeId(u.profile.rut) === rut));
    return found ? nameOf(found) : null;
  }

  static async remove(userId: string, { clinicId, actorId }: Actor) {
    const target = await prisma.user.findFirst({
      // Una cuenta que suspendió Zensya no se toca desde la sede.
      where: { id: userId, role: { in: ["ADMIN", "DOCTOR", "SECRETARY"] }, isSuperAdmin: false, status: "ACTIVE", clinicMemberships: { some: { clinicId, status: "ACTIVE" } } },
      select: { id: true, email: true, role: true, profile: { select: { firstName: true, lastName: true } }, clinicMemberships: { where: { status: "ACTIVE", clinicId: { not: clinicId } }, select: { id: true } } },
    });
    if (!target) throw new Error("Usuario no encontrado.");
    const leaveClinic = () => prisma.clinicMembership.updateMany({ where: { userId, clinicId }, data: { status: "INACTIVE" } });

    let softDeleted = true;
    if (target.clinicMemberships.length) {
      // Trabaja en otras sedes: solo pierde el acceso a esta.
      await leaveClinic();
    } else if (target.role === "DOCTOR") {
      softDeleted = (await DoctorsService.remove(userId, clinicId)).softDeleted;
    } else {
      try {
        await prisma.user.delete({ where: { id: userId } });
        softDeleted = false;
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003")) throw error;
        // Tiene cobros, citas u otros registros a su nombre: no se borra, pero deja de poder entrar.
        await prisma.$transaction([leaveClinic(), prisma.user.update({ where: { id: userId }, data: { status: "SUSPENDED", sessionVersion: { increment: 1 } } })]);
      }
    }
    await AuditService.record({ clinicId, actorId, module: "usuarios", action: "user_removed", entityType: "User", entityId: userId, security: true, summary: `Sacó del equipo a ${nameOf(target)}` });
    return { softDeleted };
  }

  static async restore(userId: string, { clinicId, actorId }: Actor) {
    const user = await prisma.user.findFirst({
      where: { id: userId, ...formerWhere(clinicId) },
      select: { id: true, email: true, role: true, status: true, profile: { select: { firstName: true, lastName: true } }, doctorProfile: { select: { isActive: true } }, clinicMemberships: { select: { clinicId: true, status: true } } },
    });
    if (!user) throw new Error("No encontramos a esa persona entre quienes ya no están en el equipo.");
    const suspended = user.status === "SUSPENDED";
    const leftByClinic = user.role === "DOCTOR" ? user.doctorProfile?.isActive === false : !user.clinicMemberships.some((m) => m.status === "ACTIVE");
    if (suspended && !leftByClinic) throw new Error("Zensya suspendió esta cuenta. Escríbenos a hola@zensya.cl y lo vemos.");
    await assertCanAddMember([clinicId], user.role);
    await prisma.$transaction([
      ...(suspended
        ? [
            // Si otra sede también le había quitado el acceso, allá sigue sin entrar.
            prisma.clinicMembership.updateMany({ where: { userId, clinicId: { not: clinicId } }, data: { status: "INACTIVE" } }),
            prisma.user.update({ where: { id: userId }, data: { status: "ACTIVE", sessionVersion: { increment: 1 } } }),
          ]
        : []),
      ...(user.doctorProfile ? [prisma.doctorProfile.update({ where: { userId }, data: { isActive: true } })] : []),
      prisma.clinicMembership.update({ where: { userId_clinicId: { userId, clinicId } }, data: { status: "ACTIVE" } }),
    ]);
    await AuditService.record({ clinicId, actorId, module: "usuarios", action: "user_restored", entityType: "User", entityId: userId, security: true, summary: `Le devolvió el acceso a ${nameOf(user)}` });
    return { name: nameOf(user) };
  }
}
