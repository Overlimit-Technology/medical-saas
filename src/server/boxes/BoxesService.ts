import { prisma } from "@/lib/prisma";
import { ResourceService } from "@/server/resources/ResourceService";
import { assertCanAdd } from "@/server/plans/EntitlementsService";

const FUTURE_APPOINTMENT_STATUSES = ["SCHEDULED", "CONFIRMED"] as const;

export class BoxesService {
  static async list(clinicId: string) {
    return prisma.box.findMany({
      where: { clinicId, isActive: true },
      orderBy: { name: "asc" },
    });
  }

  static async create(clinicId: string, name: string) {
    // PS03: tope de boxes del plan (Basic, 5).
    await assertCanAdd(clinicId, "boxes");
    const box = await prisma.box.create({
      data: { clinicId, name },
    });
    // PA11: cada box tiene su recurso espejo (mantención, ocupación).
    await ResourceService.syncBoxes(clinicId);
    return box;
  }

  static async update(id: string, clinicId: string, name: string) {
    const current = await prisma.box.findFirst({ where: { id, clinicId } });
    if (!current) {
      throw new Error("Box no encontrado.");
    }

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

    const now = new Date();
    const hasFuture = await prisma.appointment.count({
      where: {
        boxId: id,
        clinicId,
        startAt: { gt: now },
        status: { in: [...FUTURE_APPOINTMENT_STATUSES] },
      },
    });

    if (hasFuture > 0) {
      await prisma.box.update({
        where: { id },
        data: { isActive: false },
      });
      await ResourceService.syncBoxes(clinicId);
      return { softDeleted: true };
    }

    await prisma.box.delete({ where: { id } });
    return { softDeleted: false };
  }
}
