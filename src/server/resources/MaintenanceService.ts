import { prisma } from "@/lib/prisma";
import { chileDateString } from "@/lib/chileTime";
import { AuditService } from "@/server/audit/AuditService";
import { detectImagingType } from "@/server/imaging/fileSignature";
import { deleteImagingFile, getImagingFile, putImagingFile } from "@/server/imaging/imagingStorage";
import { StorageService } from "@/server/storage/StorageService";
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
      select: { id: true, name: true, kind: true, brand: true, model: true, serialNumber: true, maintenanceEveryDays: true, createdAt: true, photoKey: true, box: { select: { name: true } } },
    });
    if (!r) throw new ResourceError("No encontramos ese recurso.", 404);
    const history = await prisma.resourceMaintenance.findMany({
      where: { resourceId, clinicId },
      orderBy: { performedAt: "desc" },
      take: 100,
      select: { id: true, performedAt: true, kind: true, provider: true, cost: true, notes: true, certKey: true },
    });
    const lastScheduled = history.find((h) => countsForSchedule(h.kind))?.performedAt ?? null;
    const due = nextMaintenanceDate({ everyDays: r.maintenanceEveryDays, lastScheduled, createdAt: r.createdAt });
    return {
      resource: { id: r.id, name: r.name, kind: r.kind, brand: r.brand, model: r.model, serialNumber: r.serialNumber, maintenanceEveryDays: r.maintenanceEveryDays, box: r.box?.name ?? null, hasPhoto: Boolean(r.photoKey) },
      nextDue: due,
      state: maintenanceState(due, chileDateString(new Date())),
      history: history.map(({ certKey, ...h }) => ({ ...h, hasCertificate: Boolean(certKey), performedAt: h.performedAt.toISOString() })),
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

  /** Foto del equipo o certificado de una mantención: archivo privado, se abre solo por la API con permiso. */
  private static async fileOf(clinicId: string, resourceId: string, maintenanceId: string | null) {
    const r = await prisma.resource.findFirst({ where: { id: resourceId, clinicId, isActive: true }, select: { name: true, photoKey: true, photoProvider: true, photoMime: true, photoFileId: true } });
    if (!r) throw new ResourceError("No encontramos ese equipo.", 404);
    if (!maintenanceId) return { name: r.name, key: r.photoKey, provider: r.photoProvider, mime: r.photoMime, fileId: r.photoFileId };
    const m = await prisma.resourceMaintenance.findFirst({ where: { id: maintenanceId, resourceId, clinicId }, select: { certKey: true, certProvider: true, certMime: true, certFileId: true } });
    if (!m) throw new ResourceError("No encontramos esa mantención.", 404);
    return { name: r.name, key: m.certKey, provider: m.certProvider, mime: m.certMime, fileId: m.certFileId };
  }

  static async readFile(clinicId: string, resourceId: string, maintenanceId: string | null) {
    const f = await this.fileOf(clinicId, resourceId, maintenanceId);
    if (!f.key || !f.provider || !f.mime) throw new ResourceError("No hay un archivo guardado.", 404);
    return { buffer: await getImagingFile({ storageKey: f.key, storageProvider: f.provider, mimeType: f.mime }), mime: f.mime };
  }

  static async attachFile(session: { clinicId: string; userId: string; role: string }, resourceId: string, maintenanceId: string | null, buffer: Buffer) {
    const old = await this.fileOf(session.clinicId, resourceId, maintenanceId);
    if (!buffer.length) throw new ResourceError("El archivo está vacío.");
    if (buffer.length > MAX_EQUIPMENT_FILE) throw new ResourceError("El archivo pesa más de 10 MB.", 413);
    const type = detectImagingType(buffer);
    if (!type || (!maintenanceId && !type.mime.startsWith("image/"))) throw new ResourceError(maintenanceId ? "Sube el certificado en PDF, JPG, PNG o WebP." : "Sube la foto en JPG, PNG o WebP.", 415);
    const reservation = await StorageService.reserve({ clinicId: session.clinicId, category: "ATTACHMENT", sizeBytes: buffer.length, uploadedById: session.userId });
    let stored: Awaited<ReturnType<typeof putImagingFile>>;
    try {
      stored = await putImagingFile({ buffer, type, clinicId: session.clinicId, patientId: "equipos" });
    } catch (error) {
      await StorageService.release(reservation);
      throw error;
    }
    if (maintenanceId) await prisma.resourceMaintenance.update({ where: { id: maintenanceId }, data: { certKey: stored.storageKey, certProvider: stored.storageProvider, certMime: stored.mimeType, certFileId: reservation } });
    else await prisma.resource.update({ where: { id: resourceId }, data: { photoKey: stored.storageKey, photoProvider: stored.storageProvider, photoMime: stored.mimeType, photoFileId: reservation } });
    await StorageService.commit(reservation, { ...stored, ownerType: maintenanceId ? "ResourceMaintenance" : "Resource", ownerId: maintenanceId ?? resourceId }, { userId: session.userId, role: session.role });
    // El archivo anterior se reemplaza: se libera su espacio.
    if (old.key && old.provider && old.mime) {
      await deleteImagingFile({ storageKey: old.key, storageProvider: old.provider, mimeType: old.mime }).catch(() => undefined);
      if (old.fileId) await StorageService.release(old.fileId).catch(() => undefined);
    }
    await AuditService.record({ clinicId: session.clinicId, actorId: session.userId, module: "configuracion", action: "resource_file", entityType: "resource", entityId: resourceId, summary: `Subió ${maintenanceId ? "el certificado de una mantención" : "la foto"} de «${old.name}»` });
  }
}

export const MAX_EQUIPMENT_FILE = 10 * 1024 * 1024;
