import { prisma } from "@/lib/prisma";
import { chileDateString } from "@/lib/chileTime";
import { AuditService } from "@/server/audit/AuditService";
import { ResourceError } from "@/server/resources/ResourceService";
import { countsForSchedule, maintenanceKindLabel, maintenanceState, nextMaintenanceDate, type MaintenanceKind } from "@/lib/resources/maintenance";

/** F-029 · Ficha del equipo, historial de mantenciones y próxima fecha. */
export class MaintenanceService {
  /** Última preventiva o calibración por recurso. */
  static async lastScheduled(resourceIds: string[]) {
    if (!resourceIds.length) return new Map<string, Date>();
    const rows = await prisma.resourceMaintenance.groupBy({
      by: ["resourceId"],
      _max: { performedAt: true },
      where: { resourceId: { in: resourceIds }, kind: { in: ["PREVENTIVA", "CALIBRACION"] } },
    });
    return new Map(rows.flatMap((r) => (r._max.performedAt ? [[r.resourceId, r._max.performedAt] as const] : [])));
  }

  /** Recursos con mantención programada y su próxima fecha (para la lista y la regla de Tareas). */
  static async schedule(clinicId: string, today = chileDateString(new Date())) {
    const resources = await prisma.resource.findMany({
      where: { clinicId, isActive: true, maintenanceEveryDays: { not: null } },
      select: { id: true, name: true, maintenanceEveryDays: true, createdAt: true },
    });
    const last = await this.lastScheduled(resources.map((r) => r.id));
    return resources.map((r) => {
      const due = nextMaintenanceDate({ everyDays: r.maintenanceEveryDays, lastScheduled: last.get(r.id), createdAt: r.createdAt });
      return { id: r.id, name: r.name, due, state: maintenanceState(due, today) };
    });
  }

  static async detail(clinicId: string, resourceId: string) {
    const r = await prisma.resource.findFirst({
      where: { id: resourceId, clinicId, isActive: true },
      select: { id: true, name: true, kind: true, brand: true, model: true, serialNumber: true, maintenanceEveryDays: true, createdAt: true },
    });
    if (!r) throw new ResourceError("No encontramos ese recurso.", 404);
    const history = await prisma.resourceMaintenance.findMany({
      where: { resourceId, clinicId },
      orderBy: { performedAt: "desc" },
      take: 100,
      select: { id: true, performedAt: true, kind: true, provider: true, cost: true, notes: true },
    });
    const lastScheduled = history.find((h) => countsForSchedule(h.kind))?.performedAt ?? null;
    const due = nextMaintenanceDate({ everyDays: r.maintenanceEveryDays, lastScheduled, createdAt: r.createdAt });
    return {
      resource: { id: r.id, name: r.name, kind: r.kind, brand: r.brand, model: r.model, serialNumber: r.serialNumber, maintenanceEveryDays: r.maintenanceEveryDays },
      nextDue: due,
      state: maintenanceState(due, chileDateString(new Date())),
      history: history.map((h) => ({ ...h, performedAt: h.performedAt.toISOString() })),
    };
  }

  static async record(
    clinicId: string,
    resourceId: string,
    input: { performedAt: Date; kind: MaintenanceKind; provider?: string | null; cost?: number | null; notes?: string | null },
    actorId: string,
  ) {
    const r = await prisma.resource.findFirst({ where: { id: resourceId, clinicId, isActive: true }, select: { id: true, name: true, status: true } });
    if (!r) throw new ResourceError("No encontramos ese recurso.", 404);
    if (input.performedAt.getTime() > Date.now() + 60_000) throw new ResourceError("La fecha de la mantención no puede ser futura.");
    const row = await prisma.resourceMaintenance.create({
      data: {
        clinicId,
        resourceId,
        performedAt: input.performedAt,
        kind: input.kind,
        provider: input.provider?.trim() || null,
        cost: input.cost ?? null,
        notes: input.notes?.trim() || null,
        createdById: actorId,
      },
      select: { id: true },
    });
    await AuditService.record({
      clinicId,
      actorId,
      module: "configuracion",
      action: "resource_maintenance",
      entityType: "resource",
      entityId: resourceId,
      summary: `Registró una mantención ${maintenanceKindLabel(input.kind).toLowerCase()} de «${r.name}» (${chileDateString(input.performedAt)})`,
    });
    return { id: row.id, wasInMaintenance: r.status === "MAINTENANCE" };
  }
}
