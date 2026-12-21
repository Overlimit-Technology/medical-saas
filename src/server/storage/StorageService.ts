import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AuditService } from "@/server/audit/AuditService";
import { InternalAlertsService } from "@/server/internal-alerts/InternalAlertsService";
import {
  CATEGORY_LABEL,
  STORAGE_CATEGORIES,
  STORAGE_FULL_CODE,
  STORAGE_FULL_MESSAGE,
  alertLevelFor,
  fits,
  formatBytes,
  limitForClinic,
  type StorageCategory,
  type StorageUsage,
} from "@/lib/storage/storageLimits";

/**
 * PS04 · Espacio de la sede: cada subida reserva su tamaño antes de subir (con el candado de la sede, así dos
 * subidas simultáneas no pasan el tope juntas), se confirma al guardarse y se libera si falla.
 *
 * Cuenta: COMMITTED + RESERVED vigentes. Un registro clínico con borrado lógico sigue contando mientras su archivo
 * exista; deja de contar cuando el archivo se borra del almacenamiento (DELETED). Ver D-204.
 */

type Db = Prisma.TransactionClient | typeof prisma;

/** Minutos que dura una reserva sin confirmar (una subida caída deja de contar sola). */
const RESERVATION_MINUTES = 30;

export class StorageFullError extends Error {
  readonly code = STORAGE_FULL_CODE;
  readonly status = 507;
  constructor(readonly usage: { usedBytes: number; limitBytes: number }) {
    super(STORAGE_FULL_MESSAGE);
  }
}

async function usedBytes(db: Db, clinicId: string, now = new Date()) {
  const rows = await db.$queryRaw<Array<{ used: bigint | null; reserved: bigint | null }>>`
    SELECT
      COALESCE(SUM(CASE WHEN "status" = 'COMMITTED' THEN "sizeBytes" ELSE 0 END), 0)::bigint AS used,
      COALESCE(SUM(CASE WHEN "status" = 'RESERVED' AND "reservedUntil" > ${now} THEN "sizeBytes" ELSE 0 END), 0)::bigint AS reserved
    FROM "StoredFile" WHERE "clinicId" = ${clinicId}`;
  return { committed: Number(rows[0]?.used ?? 0), reserved: Number(rows[0]?.reserved ?? 0) };
}

async function clinicLimit(db: Db, clinicId: string) {
  const clinic = await db.clinic.findUnique({ where: { id: clinicId }, select: { storageLimitBytes: true, planName: true, storageAlertLevel: true } });
  if (!clinic) throw new Error("Sede no encontrada.");
  return { limitBytes: limitForClinic(clinic), alertLevel: clinic.storageAlertLevel };
}

export const StorageService = {
  async usage(clinicId: string, db: Db = prisma): Promise<StorageUsage> {
    const [{ committed, reserved }, { limitBytes }, groups] = await Promise.all([
      usedBytes(db, clinicId),
      clinicLimit(db, clinicId),
      db.storedFile.groupBy({ by: ["category"], where: { clinicId, status: "COMMITTED" }, _sum: { sizeBytes: true }, _count: { _all: true } }),
    ]);
    const used = committed + reserved;
    return {
      usedBytes: used,
      reservedBytes: reserved,
      limitBytes,
      percent: limitBytes > 0 ? Math.min(100, Math.round((used / limitBytes) * 1000) / 10) : 100,
      level: alertLevelFor(used, limitBytes),
      byCategory: STORAGE_CATEGORIES.map((category) => {
        const g = groups.find((x) => x.category === category);
        return { category, label: CATEGORY_LABEL[category], bytes: Number(g?._sum.sizeBytes ?? 0), count: g?._count._all ?? 0 };
      }),
    };
  },

  /**
   * Reserva espacio antes de subir. Lanza StorageFullError (507, `STORAGE_FULL`) si no cabe.
   * El candado por sede serializa las reservas: dos subidas que juntas pasan el tope no entran las dos.
   */
  async reserve(input: { clinicId: string; category: StorageCategory; sizeBytes: number; patientId?: string | null; uploadedById?: string | null }) {
    if (!Number.isInteger(input.sizeBytes) || input.sizeBytes <= 0) throw new Error("Tamaño de archivo inválido.");
    return prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`storage:${input.clinicId}`}))::text AS locked`;
        const [{ committed, reserved }, { limitBytes }] = await Promise.all([usedBytes(tx, input.clinicId), clinicLimit(tx, input.clinicId)]);
        if (!fits(committed + reserved, input.sizeBytes, limitBytes)) throw new StorageFullError({ usedBytes: committed + reserved, limitBytes });
        const row = await tx.storedFile.create({
          data: {
            clinicId: input.clinicId,
            patientId: input.patientId ?? null,
            category: input.category,
            status: "RESERVED",
            sizeBytes: BigInt(input.sizeBytes),
            uploadedById: input.uploadedById ?? null,
            reservedUntil: new Date(Date.now() + RESERVATION_MINUTES * 60_000),
          },
          select: { id: true },
        });
        return row.id;
      },
      { timeout: 20_000, maxWait: 10_000 },
    );
  },

  /** Confirma la reserva con los datos del archivo ya guardado (y su tamaño real). Luego revisa los avisos. */
  async commit(
    id: string,
    file: { storageKey: string; storageProvider: string; mimeType: string; sizeBytes?: number; ownerType?: string; ownerId?: string },
    actor?: { userId: string; role: string } | null,
  ) {
    const row = await prisma.storedFile.update({
      where: { id },
      data: {
        status: "COMMITTED",
        committedAt: new Date(),
        reservedUntil: null,
        storageKey: file.storageKey,
        storageProvider: file.storageProvider,
        mimeType: file.mimeType,
        ...(file.sizeBytes ? { sizeBytes: BigInt(file.sizeBytes) } : {}),
        ...(file.ownerType ? { ownerType: file.ownerType, ownerId: file.ownerId ?? null } : {}),
      },
      select: { clinicId: true },
    });
    await StorageService.checkAlerts(row.clinicId, actor).catch((e) => console.error("[storage] avisos", e));
  },

  /** Libera una reserva que no llegó a guardarse (la subida falló). */
  async release(id: string) {
    await prisma.storedFile.deleteMany({ where: { id, status: "RESERVED" } });
  },

  /** Asocia el archivo guardado a su registro (p. ej. el estudio de imagenología). */
  async attach(clinicId: string, storageKey: string, owner: { ownerType: string; ownerId: string }, db: Db = prisma) {
    await db.storedFile.updateMany({ where: { clinicId, storageKey, status: "COMMITTED" }, data: owner });
  },

  /**
   * F-078 · Archivo que reemplaza al anterior del mismo dueño (logo de la sede, firma de una persona): el anterior
   * deja de contar y el nuevo cuenta con su peso real. No bloquea por espacio lleno: son de 2 MB como máximo y
   * cambiar el logo o la firma no debe quedar trabado (al reemplazar se libera el anterior).
   * `everywhere`: la firma es de la persona y sirve en todas sus sedes; al cambiarla se libera en todas.
   */
  async recordReplacement(input: {
    clinicId: string;
    category: StorageCategory;
    ownerType: string;
    ownerId: string;
    sizeBytes: number;
    storageKey: string;
    mimeType: string;
    uploadedById?: string | null;
    everywhere?: boolean;
  }) {
    const now = new Date();
    await prisma.$transaction([
      prisma.storedFile.updateMany({
        where: { ...(input.everywhere ? {} : { clinicId: input.clinicId }), ownerType: input.ownerType, ownerId: input.ownerId, status: { not: "DELETED" } },
        data: { status: "DELETED", deletedAt: now },
      }),
      prisma.storedFile.create({
        data: {
          clinicId: input.clinicId,
          category: input.category,
          status: "COMMITTED",
          sizeBytes: BigInt(Math.max(1, Math.round(input.sizeBytes))),
          storageKey: input.storageKey,
          storageProvider: "cloudinary",
          mimeType: input.mimeType,
          ownerType: input.ownerType,
          ownerId: input.ownerId,
          uploadedById: input.uploadedById ?? null,
          committedAt: now,
        },
      }),
    ]);
    await StorageService.checkAlerts(input.clinicId, null).catch(() => undefined);
  },

  /** El dueño quitó su archivo (logo, firma): deja de contar donde estaba. */
  async releaseOwned(input: { clinicId?: string; ownerType: string; ownerId: string }) {
    const where = { ...(input.clinicId ? { clinicId: input.clinicId } : {}), ownerType: input.ownerType, ownerId: input.ownerId, status: { not: "DELETED" } };
    const clinics = await prisma.storedFile.findMany({ where, select: { clinicId: true }, distinct: ["clinicId"] });
    await prisma.storedFile.updateMany({ where, data: { status: "DELETED", deletedAt: new Date() } });
    // El nivel de aviso baja si se liberó espacio (así se vuelve a avisar si sube otra vez).
    for (const c of clinics) await StorageService.checkAlerts(c.clinicId, null).catch(() => undefined);
  },

  /** El archivo se borró del almacenamiento: deja de contar. */
  async markDeleted(clinicId: string, storageKey: string, db: Db = prisma) {
    await db.storedFile.updateMany({ where: { clinicId, storageKey, status: { not: "DELETED" } }, data: { status: "DELETED", deletedAt: new Date() } });
    await StorageService.checkAlerts(clinicId, null).catch(() => undefined);
  },

  /**
   * Avisa a administración al pasar el 80 %, el 95 % y al llenarse, una vez por nivel. Si el uso baja, el nivel
   * baja sin avisar (y se volverá a avisar si sube otra vez).
   */
  async checkAlerts(clinicId: string, actor?: { userId: string; role: string } | null) {
    const usage = await StorageService.usage(clinicId);
    const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { storageAlertLevel: true } });
    const previous = clinic?.storageAlertLevel ?? 0;
    if (usage.level === previous) return usage.level;
    // Condición en el update: si dos subidas cruzan el nivel a la vez, solo una avisa.
    const moved = await prisma.clinic.updateMany({ where: { id: clinicId, storageAlertLevel: previous }, data: { storageAlertLevel: usage.level } });
    if (!moved.count || usage.level < previous || !actor) return usage.level;
    const title = usage.level === 100 ? "Se llenó el espacio de la sede" : `La sede usó el ${usage.level} % de su espacio`;
    const message =
      usage.level === 100
        ? `Se usaron ${formatBytes(usage.usedBytes)} de ${formatBytes(usage.limitBytes)}. Las subidas nuevas están bloqueadas hasta liberar espacio o ampliar el plan (Configuración › Plan).`
        : `Se usaron ${formatBytes(usage.usedBytes)} de ${formatBytes(usage.limitBytes)}. Revisa el uso en Configuración › Plan.`;
    await InternalAlertsService.createAndDispatch({
      origin: "almacenamiento",
      clinicId,
      actorUserId: actor.userId,
      actorRole: "ADMIN",
      title,
      message,
      targetRoles: ["ADMIN"],
      referenceType: "STORAGE",
      referenceId: clinicId,
      includeActor: actor.role === "ADMIN",
      dispatchEmail: usage.level >= 95,
    });
    await AuditService.record({
      clinicId,
      actorId: null,
      actorName: "Sistema",
      module: "configuracion",
      action: "storage_alert",
      entityType: "clinic",
      entityId: clinicId,
      summary: `${title}: ${formatBytes(usage.usedBytes)} de ${formatBytes(usage.limitBytes)}`,
    });
    return usage.level;
  },
};

/** Respuesta HTTP para StorageFullError (507 con código claro y el enlace al plan, en la misma pestaña). */
export function storageFullBody(error: StorageFullError) {
  return { ok: false, code: error.code, error: error.message, planHref: "/configuracion/plan", usedBytes: error.usage.usedBytes, limitBytes: error.usage.limitBytes };
}
