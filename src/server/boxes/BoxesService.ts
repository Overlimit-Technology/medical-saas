import { prisma } from "@/lib/prisma";
import { ResourceService } from "@/server/resources/ResourceService";
import { assertCanAdd } from "@/server/plans/EntitlementsService";

/** El nombre es único en la sede, también entre los boxes que se quitaron (sus citas antiguas lo siguen mostrando). */
const sameName = (clinicId: string, name: string, not?: string) =>
  prisma.box.findFirst({ where: { clinicId, name, ...(not ? { id: { not } } : {}) }, select: { id: true, isActive: true } });

export class BoxesService {
  static async list(clinicId: string) {
    return prisma.box.findMany({
      where: { clinicId, isActive: true },
      orderBy: { name: "asc" },
    });
  }

  static async create(clinicId: string, input: string) {
    const name = input.trim();
    const same = await sameName(clinicId, name);
    if (same?.isActive) throw new Error("Ya tienes un box con ese nombre.");
    // PS03: tope de boxes del plan (Basic, 5).
    await assertCanAdd(clinicId, "boxes");
    // Uno que se había quitado vuelve con sus citas; si no, es nuevo.
    const box = same ? await prisma.box.update({ where: { id: same.id }, data: { isActive: true } }) : await prisma.box.create({ data: { clinicId, name } });
    // PA11: cada box tiene su recurso espejo (mantención, ocupación).
    await ResourceService.syncBoxes(clinicId);
    return box;
  }

  static async update(id: string, clinicId: string, input: string) {
    const name = input.trim();
    const current = await prisma.box.findFirst({ where: { id, clinicId } });
    if (!current) {
      throw new Error("Box no encontrado.");
    }
    const same = await sameName(clinicId, name, id);
    if (same) throw new Error(same.isActive ? "Ya tienes un box con ese nombre." : `«${name}» era un box que quitaste. Agrégalo de nuevo o usa otro nombre.`);

    const box = await prisma.box.update({
      where: { id },
      data: { name },
    });
    await ResourceService.syncBoxes(clinicId);
    return box;
  }

  static async remove(id: string, clinicId: string) {
    const current = await prisma.box.findFirst({ where: { id, clinicId } });
    if (!current) {
      throw new Error("Box no encontrado.");
    }

    // Con citas (pasadas o futuras) no se borra: se deja de ofrecer y el historial queda intacto.
    const [citas, grupos] = await Promise.all([prisma.appointment.count({ where: { boxId: id, clinicId } }), prisma.groupSession.count({ where: { boxId: id, clinicId } })]);
    const used = citas + grupos > 0;
    if (used) {
      await prisma.box.update({ where: { id }, data: { isActive: false } });
      await ResourceService.syncBoxes(clinicId);
      return { softDeleted: true };
    }

    await prisma.box.delete({ where: { id } });
    return { softDeleted: false };
  }
}
