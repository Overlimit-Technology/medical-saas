import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { signPrivatePdfUpload } from "@/lib/cloudinary";
import { canShareStudy } from "@/lib/imaging/viewerAnnotations";
import { professionalName } from "@/lib/people/professionalName";
import { AuditService } from "@/server/audit/AuditService";
import { requireCareAccess } from "@/server/clinical/CareAccess";
import { DicomError } from "@/server/imaging/DicomService";
import { DicomReviewService } from "@/server/imaging/DicomReviewService";
import { imagingFolder, storageKeyBelongsTo, validateImagingFile } from "@/server/imaging/fileSignature";
import { deleteImagingFile, getImagingFile, imagingProvider } from "@/server/imaging/imagingStorage";
import { StorageService } from "@/server/storage/StorageService";

/** Lo que se hace con una imagen ya guardada en la ficha: mostrársela al paciente, quitarla y deshacer. */
type Actor = { userId: string; clinicId: string; role: string; canSeeClinical: boolean };

async function rowOf(actor: Actor, patientId: string, imagingId: string, removed = false) {
  const row = await prisma.patientImaging.findFirst({
    where: { id: imagingId, patientId, clinicId: actor.clinicId, removedAt: removed ? { not: null } : null },
    select: { id: true, patientId: true, studyName: true, imagingStudyId: true, uploadedById: true, removedAt: true, removedById: true },
  });
  if (!row) throw new DicomError("Imagen no encontrada.", 404, "IMAGING_NOT_FOUND");
  return row;
}

export const PatientImagingService = {
  /** Nombre visible de quien sube la imagen. */
  async nameOf(userId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true, profile: { select: { firstName: true, lastName: true } } } });
    return professionalName(user, "Equipo de la clínica");
  },

  /** «El paciente lo ve en su portal». Los estudios del CD llevan su propia marca. */
  async share(actor: Actor, patientId: string, imagingId: string, shared: boolean) {
    const row = await rowOf(actor, patientId, imagingId);
    if (row.imagingStudyId) return { shared: Boolean((await DicomReviewService.share(actor, row.imagingStudyId, shared)).sharedAt) };
    if (!canShareStudy(actor)) throw new DicomError("Solo un profesional o un administrador decide qué ve el paciente.", 403, "SHARE_FORBIDDEN");
    await requireCareAccess(actor, row.patientId);
    await prisma.patientImaging.update({ where: { id: row.id }, data: { sharedAt: shared ? new Date() : null } });
    await AuditService.record({
      clinicId: actor.clinicId,
      actorId: actor.userId,
      module: "ficha",
      action: shared ? "imaging_shared_portal" : "imaging_unshared_portal",
      entityType: "patient",
      entityId: row.patientId,
      summary: `${shared ? "Mostró" : "Dejó de mostrar"} al paciente «${row.studyName}» en su portal`,
    });
    return { shared };
  },

  /**
   * Quita una imagen de la ficha con su motivo. No se borra: deja de verse, queda guardada y se puede deshacer. El
   * estudio del CD libera su número, para poder subirlo en la ficha que corresponde.
   */
  async remove(actor: Actor, patientId: string, imagingId: string, reason: string) {
    const row = await rowOf(actor, patientId, imagingId);
    // Quien la subió puede corregir su error; si no, hay que atender a la persona.
    if (row.uploadedById !== actor.userId) {
      if (!actor.canSeeClinical) throw new DicomError("La puede quitar quien la subió o quien atiende a esta persona.", 403, "REMOVE_FORBIDDEN");
      await requireCareAccess(actor, row.patientId);
    }
    const at = new Date();
    const data = { removedAt: at, removedById: actor.userId, removedReason: reason, sharedAt: null };
    const study = row.imagingStudyId ? await prisma.imagingStudy.findUnique({ where: { id: row.imagingStudyId }, select: { id: true, studyInstanceUid: true } }) : null;
    await prisma.$transaction([
      prisma.patientImaging.update({ where: { id: row.id }, data }),
      ...(study
        ? [
            prisma.patientImaging.updateMany({ where: { clinicId: actor.clinicId, reportOfStudyId: study.id, removedAt: null }, data }),
            prisma.imagingStudy.update({
              where: { id: study.id },
              data: { deletedAt: at, portalSharedAt: null, portalSharedById: null, studyInstanceUid: `${study.studyInstanceUid.split("#")[0]}#${study.id}` },
            }),
          ]
        : []),
    ]);
    await AuditService.record({
      clinicId: actor.clinicId,
      actorId: actor.userId,
      module: "ficha",
      action: "imaging_removed",
      entityType: "patient",
      entityId: row.patientId,
      summary: `Quitó «${row.studyName}» de la ficha: ${reason.toLowerCase()}`,
      security: true,
    });
  },

  /** Deshacer: solo quien la quitó, o administración. */
  async restore(actor: Actor, patientId: string, imagingId: string) {
    const row = await rowOf(actor, patientId, imagingId, true);
    if (row.removedById !== actor.userId && actor.role !== "ADMIN") throw new DicomError("La puede devolver quien la quitó o administración.", 403, "RESTORE_FORBIDDEN");
    const back = { removedAt: null, removedById: null, removedReason: null };
    const study = row.imagingStudyId ? await prisma.imagingStudy.findUnique({ where: { id: row.imagingStudyId }, select: { id: true, studyInstanceUid: true } }) : null;
    const original = study?.studyInstanceUid.split("#")[0];
    if (study && original && (await prisma.imagingStudy.findUnique({ where: { clinicId_studyInstanceUid: { clinicId: actor.clinicId, studyInstanceUid: original } }, select: { id: true } }))) {
      throw new DicomError("Este estudio ya se volvió a subir.", 409, "DICOM_ALREADY_BACK");
    }
    await prisma.$transaction([
      prisma.patientImaging.update({ where: { id: row.id }, data: back }),
      ...(study
        ? [
            prisma.patientImaging.updateMany({ where: { clinicId: actor.clinicId, reportOfStudyId: study.id, removedAt: row.removedAt }, data: back }),
            prisma.imagingStudy.update({ where: { id: study.id }, data: { deletedAt: null, studyInstanceUid: original } }),
          ]
        : []),
    ]);
    await AuditService.record({
      clinicId: actor.clinicId,
      actorId: actor.userId,
      module: "ficha",
      action: "imaging_restored",
      entityType: "patient",
      entityId: row.patientId,
      summary: `Devolvió «${row.studyName}» a la ficha`,
    });
  },

  /**
   * PDF que no cabe en una petición al servidor: el navegador lo sube directo, con una firma de un solo archivo, y
   * `finishPdf` lo revisa antes de aceptarlo. Con almacenamiento local no hace falta: va por la ruta normal.
   */
  async startPdf(actor: Actor, patientId: string, sizeBytes: number) {
    if (imagingProvider() !== "cloudinary") return { direct: null };
    const reservationId = await StorageService.reserve({ clinicId: actor.clinicId, category: "IMAGING", sizeBytes, patientId, uploadedById: actor.userId });
    const storageKey = `${imagingFolder(actor.clinicId, patientId)}/${randomUUID().replace(/-/g, "")}`;
    try {
      return { direct: { ...signPrivatePdfUpload(storageKey), storageKey, reservationId } };
    } catch (error) {
      await StorageService.release(reservationId);
      throw error;
    }
  },

  async finishPdf(actor: Actor, patientId: string, input: { storageKey: string; reservationId: string }) {
    const reservation = await prisma.storedFile.findFirst({
      where: { id: input.reservationId, clinicId: actor.clinicId, patientId, uploadedById: actor.userId, status: "RESERVED", category: "IMAGING" },
      select: { id: true },
    });
    if (!reservation || !storageKeyBelongsTo(input.storageKey, actor.clinicId, patientId)) throw new DicomError("La subida venció. Vuelve a elegir el archivo.", 409, "UPLOAD_EXPIRED");
    const file = { storageKey: input.storageKey, storageProvider: imagingProvider(), mimeType: "application/pdf" };
    const bytes = await getImagingFile(file).catch(() => null);
    const check = bytes ? validateImagingFile(bytes) : null;
    if (!bytes || !check?.ok || check.type.mime !== "application/pdf") {
      await StorageService.release(reservation.id);
      if (bytes) await deleteImagingFile(file).catch(() => undefined);
      throw new DicomError(check && !check.ok ? check.error : "El archivo no llegó completo. Prueba de nuevo.", 400, "UPLOAD_INVALID");
    }
    const stored = { ...file, sizeBytes: bytes.length };
    await StorageService.commit(reservation.id, stored, { userId: actor.userId, role: actor.role });
    return stored;
  },
};
