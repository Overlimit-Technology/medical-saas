import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";

/**
 * Solicitudes de tareas desde el enlace público de la sede (fase 3 · bloque 1). La persona externa pide
 * algo (por ejemplo, «llamar a mi familiar»); la administración lo aprueba, y al aprobar se crea una tarea.
 * Nada clínico: el formulario pide que no se escriban datos de salud.
 */
export type TaskRequestSession = { userId: string; clinicId: string };

export class TaskRequestService {
  static async ensureKey(clinicId: string): Promise<string> {
    const current = await prisma.clinicSettings.findUnique({ where: { clinicId }, select: { requestKey: true } });
    if (current?.requestKey) return current.requestKey;
    const key = randomBytes(9).toString("base64url");
    await prisma.clinicSettings.upsert({
      where: { clinicId },
      create: { clinicId, requestKey: key },
      update: { requestKey: key },
    });
    return key;
  }

  static async publicInfo(key: string) {
    const settings = await prisma.clinicSettings.findUnique({ where: { requestKey: key }, select: { clinicId: true } });
    if (!settings) return null;
    const clinic = await prisma.clinic.findUnique({ where: { id: settings.clinicId }, select: { name: true } });
    return { clinicId: settings.clinicId, clinicName: clinic?.name ?? "Clínica" };
  }

  static async submit(key: string, input: { title: string; details: string; requesterName: string; requesterContact: string }) {
    const info = await this.publicInfo(key);
    if (!info) return null;
    const row = await prisma.taskRequest.create({
      data: {
        clinicId: info.clinicId,
        title: input.title.trim().slice(0, 160),
        details: input.details.trim().slice(0, 1000),
        requesterName: input.requesterName.trim().slice(0, 120),
        requesterContact: input.requesterContact.trim().slice(0, 120),
      },
      select: { id: true },
    });
    return { id: row.id };
  }

  static async list(s: TaskRequestSession, status: "PENDING" | "APPROVED" | "REJECTED" = "PENDING", limit = 50) {
    return prisma.taskRequest.findMany({
      where: { clinicId: s.clinicId, status },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: { id: true, title: true, details: true, requesterName: true, requesterContact: true, status: true, createdAt: true, taskId: true },
    });
  }

  /** Aprobar crea una tarea abierta (origen manual); rechazar solo cambia el estado. Ambos quedan con quién y cuándo. */
  static async decide(s: TaskRequestSession, id: string, approve: boolean) {
    const req = await prisma.taskRequest.findFirst({ where: { id, clinicId: s.clinicId }, select: { id: true, title: true, details: true, status: true } });
    if (!req) throw new Error("Solicitud no encontrada.");
    if (req.status !== "PENDING") throw new Error("Esta solicitud ya fue resuelta.");
    if (!approve) {
      await prisma.taskRequest.update({ where: { id: req.id }, data: { status: "REJECTED", decidedAt: new Date(), decidedById: s.userId } });
      return { status: "REJECTED" as const, taskId: null };
    }
    const task = await prisma.task.create({
      data: { clinicId: s.clinicId, title: req.title, notes: req.details || null, type: "OTHER", origin: "MANUAL", createdById: s.userId },
      select: { id: true },
    });
    await prisma.taskRequest.update({ where: { id: req.id }, data: { status: "APPROVED", taskId: task.id, decidedAt: new Date(), decidedById: s.userId } });
    return { status: "APPROVED" as const, taskId: task.id };
  }
}
