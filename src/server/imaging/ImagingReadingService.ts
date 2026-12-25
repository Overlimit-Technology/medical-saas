import { prisma } from "@/lib/prisma";
import { acceptThumb } from "@/lib/imaging/thumbnail";
import { professionalName } from "@/lib/people/professionalName";
import { AuditService } from "@/server/audit/AuditService";
import { requireCareAccess } from "@/server/clinical/CareAccess";
import { decryptField, encryptField } from "@/server/security/fieldCrypto";
import { DicomError } from "@/server/imaging/DicomService";
import { openThumb } from "@/server/imaging/thumbs";

/**
 * Lo que acompaña a las imágenes de la ficha: la lectura escrita por el profesional (nunca se borra: cada cambio es
 * una versión nueva), las miniaturas y el informe que venía en el CD.
 */
type Actor = { userId: string; clinicId: string; role: string };

export const READING_MAX = 8000;
/** Miniaturas por pedido: una pantalla de la galería. */
export const THUMBS_PER_REQUEST = 24;

export type Reading = { id: string; text: string; authorName: string; createdAt: string };

const shapeReading = (r: { id: string; text: string; authorName: string; createdAt: Date }): Reading => {
  let text: string;
  try {
    text = decryptField(r.text);
  } catch {
    text = "No se puede leer esta lectura. Avísale a administración.";
  }
  return { id: r.id, text, authorName: r.authorName, createdAt: r.createdAt.toISOString() };
};

/** Escribir una lectura es un acto profesional: quien solo administra puede leerla, no escribirla. */
async function readerOf(actor: Actor) {
  const user = await prisma.user.findFirst({
    where: { id: actor.userId },
    select: { name: true, email: true, profile: { select: { firstName: true, lastName: true } }, doctorProfile: { select: { id: true } } },
  });
  return { can: actor.role === "DOCTOR" || Boolean(user?.doctorProfile), name: professionalName(user, "Profesional") };
}

async function rowOf(actor: Actor, imagingId: string, patientId?: string) {
  const row = await prisma.patientImaging.findFirst({
    where: { id: imagingId, clinicId: actor.clinicId, removedAt: null, ...(patientId ? { patientId } : {}) },
    select: { id: true, patientId: true, studyName: true, imagingStudyId: true },
  });
  if (!row) throw new DicomError("Imagen no encontrada.", 404, "IMAGING_NOT_FOUND");
  await requireCareAccess(actor, row.patientId);
  return row;
}

export const ImagingReadingService = {
  async canWrite(actor: Actor) {
    return (await readerOf(actor)).can;
  },

  /** Todas las versiones, de la más nueva a la más antigua. */
  async list(actor: Actor, imagingId: string, patientId?: string): Promise<Reading[]> {
    const row = await rowOf(actor, imagingId, patientId);
    const rows = await prisma.imagingReading.findMany({ where: { clinicId: actor.clinicId, patientImagingId: row.id }, orderBy: { createdAt: "desc" } });
    return rows.map(shapeReading);
  },

  async add(actor: Actor, imagingId: string, text: string, patientId?: string): Promise<Reading> {
    const clean = text.trim();
    if (clean.length < 3) throw new DicomError("Escribe la lectura antes de guardarla.", 400, "READING_EMPTY");
    if (clean.length > READING_MAX) throw new DicomError("La lectura es demasiado larga.", 400, "READING_TOO_LONG");
    const row = await rowOf(actor, imagingId, patientId);
    const reader = await readerOf(actor);
    if (!reader.can) throw new DicomError("La lectura la escribe un profesional de salud.", 403, "READING_FORBIDDEN");
    // Doble clic o reintento: si la última versión dice lo mismo, no se repite.
    const last = await prisma.imagingReading.findFirst({ where: { clinicId: actor.clinicId, patientImagingId: row.id }, orderBy: { createdAt: "desc" } });
    if (last && last.authorId === actor.userId && shapeReading(last).text === clean) return shapeReading(last);
    const [created] = await prisma.$transaction([
      prisma.imagingReading.create({
        data: { clinicId: actor.clinicId, patientImagingId: row.id, text: encryptField(clean), authorId: actor.userId, authorName: reader.name },
      }),
      prisma.patientImaging.update({ where: { id: row.id }, data: { status: "completado" } }),
    ]);
    await AuditService.record({
      clinicId: actor.clinicId,
      actorId: actor.userId,
      module: "ficha",
      action: last ? "imaging_reading_changed" : "imaging_reading_added",
      entityType: "patient",
      entityId: row.patientId,
      summary: `${last ? "Cambió" : "Escribió"} la lectura de «${row.studyName}»`,
    });
    return shapeReading(created);
  },

  /** Última lectura de cada imagen, para la galería. */
  async latest(clinicId: string, imagingIds: string[]): Promise<Map<string, Reading>> {
    if (!imagingIds.length) return new Map();
    const rows = await prisma.imagingReading.findMany({
      where: { clinicId, patientImagingId: { in: imagingIds } },
      orderBy: [{ patientImagingId: "asc" }, { createdAt: "desc" }],
      distinct: ["patientImagingId"],
    });
    return new Map(rows.map((r) => [r.patientImagingId, shapeReading(r)]));
  },

  /** Miniaturas de varias filas de una vez (la ruta ya comprobó que puede leer la ficha). */
  async thumbs(clinicId: string, patientId: string, imagingIds: string[]): Promise<Record<string, string>> {
    const rows = await prisma.patientImaging.findMany({
      where: { clinicId, patientId, removedAt: null, id: { in: imagingIds.slice(0, THUMBS_PER_REQUEST) } },
      select: { id: true, thumbnail: true, imagingStudyId: true },
    });
    const studyIds = rows.map((r) => r.imagingStudyId).filter((x): x is string => Boolean(x));
    const series = studyIds.length
      ? await prisma.imagingSeries.findMany({
          where: { studyId: { in: studyIds }, thumbnail: { not: null } },
          orderBy: [{ studyId: "asc" }, { seriesNumber: "asc" }, { createdAt: "asc" }],
          distinct: ["studyId"],
          select: { studyId: true, thumbnail: true },
        })
      : [];
    const byStudy = new Map(series.map((s) => [s.studyId, s.thumbnail]));
    const out: Record<string, string> = {};
    for (const r of rows) {
      const url = openThumb(r.thumbnail ?? (r.imagingStudyId ? byStudy.get(r.imagingStudyId) : null));
      if (url) out[r.id] = url;
    }
    return out;
  },

  /**
   * Guarda la miniatura de las series que todavía no la tienen. Nunca reemplaza una existente. Quien acaba de subir el
   * estudio puede guardarla aunque no atienda a la persona (recepción importa el CD).
   */
  async saveSeriesThumbs(actor: Actor, studyId: string, items: Array<{ seriesId?: string; seriesUid?: string; image: string }>) {
    const study = await prisma.imagingStudy.findFirst({ where: { id: studyId, clinicId: actor.clinicId, deletedAt: null }, select: { id: true, patientId: true, uploadedById: true } });
    if (!study) throw new DicomError("Estudio no encontrado.", 404, "DICOM_NOT_FOUND");
    if (study.uploadedById !== actor.userId) await requireCareAccess(actor, study.patientId);
    let saved = 0;
    for (const item of items) {
      const b64 = acceptThumb(item.image);
      if (!b64 || (!item.seriesId && !item.seriesUid)) continue;
      const r = await prisma.imagingSeries.updateMany({
        where: { studyId: study.id, thumbnail: null, ...(item.seriesId ? { id: item.seriesId } : { seriesInstanceUid: item.seriesUid }) },
        data: { thumbnail: encryptField(b64) },
      });
      saved += r.count;
    }
    return { saved };
  },
};
