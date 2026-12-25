import { prisma } from "@/lib/prisma";
import { DICOM_MAX_INSTANCE_BYTES } from "@/lib/imaging/dicomPaths";
import { anonymizeDicom, AnonymizeError } from "@/lib/imaging/dicomAnonymize";
import { canEditAnnotation, canShareStudy, portalCanSeeStudy, sanitizeAnnotation, type StoredAnnotation } from "@/lib/imaging/viewerAnnotations";
import { professionalName } from "@/lib/people/professionalName";
import { AuditService } from "@/server/audit/AuditService";
import { requireCareAccess } from "@/server/clinical/CareAccess";
import { decryptField, encryptField } from "@/server/security/fieldCrypto";
import { DicomError } from "@/server/imaging/DicomService";
import { openDicomStream } from "@/server/imaging/dicomStorage";

/**
 * PA18 · Lo que el visor guarda o consulta además de las imágenes: mediciones y anotaciones por estudio, serie e
 * imagen (con autor y fecha), imágenes clave, estudios anteriores para comparar, exportación anonimizada y el
 * permiso para que el paciente vea el estudio en su portal.
 */
type Actor = { userId: string; clinicId: string; role: string };

async function studyOf(actor: Actor, studyId: string) {
  const study = await prisma.imagingStudy.findFirst({
    where: { id: studyId, clinicId: actor.clinicId, deletedAt: null },
    select: { id: true, patientId: true, modalities: true, description: true, studyDate: true, status: true, portalSharedAt: true, portalSharedById: true, deletedAt: true },
  });
  if (!study) throw new DicomError("Estudio no encontrado.", 404, "DICOM_NOT_FOUND");
  await requireCareAccess(actor, study.patientId);
  return study;
}

/** La serie y la instancia deben ser de ese estudio (no se aceptan ids de otro estudio u otra sede). */
async function assertImageInStudy(studyId: string, seriesId: string, instanceId: string) {
  const inst = await prisma.imagingInstance.findFirst({ where: { id: instanceId, seriesId, series: { studyId } }, select: { id: true, frames: true } });
  if (!inst) throw new DicomError("La imagen no es de este estudio.", 400, "DICOM_BAD_IMAGE");
  return inst;
}

async function namesOf(ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const users = await prisma.user.findMany({ where: { id: { in: Array.from(new Set(ids)) } }, select: { id: true, name: true, email: true, profile: { select: { firstName: true, lastName: true } } } });
  return new Map(users.map((u) => [u.id, professionalName(u, "Usuario")]));
}

async function readWhole(storageKey: string, provider: string): Promise<Uint8Array> {
  const file = await openDicomStream(storageKey, provider);
  if (file.body instanceof Uint8Array) return file.body;
  const reader = file.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > DICOM_MAX_INSTANCE_BYTES) throw new DicomError("La imagen es demasiado grande para exportarla.", 413, "DICOM_TOO_LARGE");
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

export const DicomReviewService = {
  // ── Mediciones y anotaciones ───────────────────────────────────────────────────────────────────────────────────
  async annotations(actor: Actor, studyId: string) {
    await studyOf(actor, studyId);
    const rows = await prisma.imagingAnnotation.findMany({ where: { clinicId: actor.clinicId, studyId }, orderBy: { createdAt: "asc" } });
    const names = await namesOf(rows.map((r) => r.authorId));
    return rows.flatMap((r) => {
      try {
        const stored = JSON.parse(decryptField(r.data)) as StoredAnnotation;
        return [{ ...stored, authorId: r.authorId, authorName: names.get(r.authorId) ?? "Usuario", createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(), canEdit: canEditAnnotation(actor, r.authorId) }];
      } catch {
        return [];
      }
    });
  },

  async saveAnnotation(actor: Actor, studyId: string, input: { seriesId: string; annotation: unknown }) {
    await studyOf(actor, studyId);
    const stored = sanitizeAnnotation(input.annotation, input.seriesId);
    if (!stored) throw new DicomError("La medición no es válida o es demasiado grande.", 400, "DICOM_BAD_ANNOTATION");
    await assertImageInStudy(studyId, stored.seriesId, stored.ref.instanceId);
    const existing = await prisma.imagingAnnotation.findUnique({ where: { studyId_uid: { studyId, uid: stored.uid } }, select: { authorId: true, clinicId: true } });
    if (existing && (existing.clinicId !== actor.clinicId || !canEditAnnotation(actor, existing.authorId))) throw new DicomError("Solo quien hizo la medición puede cambiarla.", 403, "DICOM_NOT_AUTHOR");
    const data = encryptField(JSON.stringify(stored));
    const row = existing
      ? await prisma.imagingAnnotation.update({ where: { studyId_uid: { studyId, uid: stored.uid } }, data: { data, toolName: stored.toolName, seriesId: stored.seriesId, instanceId: stored.ref.instanceId, frame: stored.ref.frame } })
      : await prisma.imagingAnnotation.create({
          data: { clinicId: actor.clinicId, studyId, seriesId: stored.seriesId, instanceId: stored.ref.instanceId, frame: stored.ref.frame, uid: stored.uid, toolName: stored.toolName, data, authorId: actor.userId },
        });
    return { uid: row.uid, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
  },

  async deleteAnnotation(actor: Actor, studyId: string, uid: string) {
    await studyOf(actor, studyId);
    const row = await prisma.imagingAnnotation.findUnique({ where: { studyId_uid: { studyId, uid } }, select: { id: true, authorId: true, clinicId: true } });
    if (!row || row.clinicId !== actor.clinicId) return { deleted: false };
    if (!canEditAnnotation(actor, row.authorId)) throw new DicomError("Solo quien hizo la medición puede borrarla.", 403, "DICOM_NOT_AUTHOR");
    await prisma.imagingAnnotation.delete({ where: { id: row.id } });
    return { deleted: true };
  },

  // ── Imágenes clave ─────────────────────────────────────────────────────────────────────────────────────────────
  async keyImages(actor: Actor, studyId: string) {
    await studyOf(actor, studyId);
    const rows = await prisma.imagingKeyImage.findMany({ where: { clinicId: actor.clinicId, studyId }, orderBy: { createdAt: "asc" } });
    const names = await namesOf(rows.map((r) => r.authorId));
    return rows.map((r) => ({ id: r.id, seriesId: r.seriesId, instanceId: r.instanceId, frame: r.frame, note: r.note, authorName: names.get(r.authorId) ?? "Usuario", createdAt: r.createdAt.toISOString() }));
  },

  /** Marca o desmarca una imagen como clave. Devuelve si quedó marcada. */
  async toggleKeyImage(actor: Actor, studyId: string, input: { seriesId: string; instanceId: string; frame: number; note?: string | null }) {
    await studyOf(actor, studyId);
    await assertImageInStudy(studyId, input.seriesId, input.instanceId);
    const where = { studyId_instanceId_frame: { studyId, instanceId: input.instanceId, frame: input.frame } };
    const existing = await prisma.imagingKeyImage.findUnique({ where, select: { id: true } });
    if (existing) {
      await prisma.imagingKeyImage.delete({ where: { id: existing.id } });
      return { marked: false };
    }
    await prisma.imagingKeyImage.create({
      data: { clinicId: actor.clinicId, studyId, seriesId: input.seriesId, instanceId: input.instanceId, frame: input.frame, note: input.note?.trim().slice(0, 300) || null, authorId: actor.userId },
    });
    return { marked: true };
  },

  // ── Comparar con estudios anteriores ───────────────────────────────────────────────────────────────────────────
  /** Otros estudios del mismo paciente con alguna modalidad en común, del más reciente al más antiguo. */
  async priorStudies(actor: Actor, studyId: string) {
    const study = await studyOf(actor, studyId);
    const rows = await prisma.imagingStudy.findMany({
      where: { clinicId: actor.clinicId, patientId: study.patientId, id: { not: study.id }, deletedAt: null, status: { in: ["READY", "PARTIAL"] } },
      orderBy: [{ studyDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      take: 40,
      select: { id: true, description: true, studyDate: true, modalities: true, seriesCount: true, instanceCount: true },
    });
    // Primero los del mismo tipo: casi siempre se compara radiografía con radiografía.
    const same = (r: { modalities: string[] }) => !study.modalities.length || r.modalities.some((m) => study.modalities.includes(m));
    return [...rows.filter(same), ...rows.filter((r) => !same(r))].map((r) => ({ ...r, sameType: same(r), studyDate: r.studyDate?.toISOString() ?? null }));
  },

  // ── Compartir con el paciente ──────────────────────────────────────────────────────────────────────────────────
  async share(actor: Actor & { canSeeClinical: boolean }, studyId: string, shared: boolean) {
    if (!canShareStudy(actor)) throw new DicomError("Solo un profesional o un administrador puede compartir estudios con el paciente.", 403, "DICOM_SHARE_FORBIDDEN");
    const study = await studyOf(actor, studyId);
    if (shared && study.status !== "READY" && study.status !== "PARTIAL") throw new DicomError("El estudio aún no termina de subirse.", 409, "DICOM_NOT_READY");
    await prisma.$transaction([
      prisma.imagingStudy.update({ where: { id: study.id }, data: shared ? { portalSharedAt: new Date(), portalSharedById: actor.userId } : { portalSharedAt: null, portalSharedById: null } }),
      // El informe que venía en el CD va con sus imágenes: se muestran o se esconden juntos.
      prisma.patientImaging.updateMany({ where: { clinicId: actor.clinicId, reportOfStudyId: study.id, removedAt: null }, data: { sharedAt: shared ? new Date() : null } }),
    ]);
    await AuditService.record({
      clinicId: actor.clinicId,
      actorId: actor.userId,
      module: "ficha",
      action: shared ? "dicom_shared_portal" : "dicom_unshared_portal",
      entityType: "patient",
      entityId: study.patientId,
      summary: `${shared ? "Compartió" : "Dejó de compartir"} con el paciente el estudio «${study.description ?? "Estudio DICOM"}»${shared ? " (portal › Documentos › Imágenes)" : ""}`,
    });
    const names = await namesOf(shared ? [actor.userId] : []);
    return { sharedAt: shared ? new Date().toISOString() : null, sharedBy: shared ? names.get(actor.userId) ?? null : null };
  },

  async shareState(actor: Actor, studyId: string) {
    const study = await studyOf(actor, studyId);
    const names = await namesOf(study.portalSharedById ? [study.portalSharedById] : []);
    return { sharedAt: study.portalSharedAt?.toISOString() ?? null, sharedBy: study.portalSharedById ? names.get(study.portalSharedById) ?? null : null };
  },

  // ── Exportación anonimizada ────────────────────────────────────────────────────────────────────────────────────
  async anonymizedInstance(actor: Actor, instanceId: string) {
    const inst = await prisma.imagingInstance.findFirst({
      where: { id: instanceId, series: { study: { clinicId: actor.clinicId, deletedAt: null } } },
      select: { storageKey: true, storageProvider: true, series: { select: { study: { select: { id: true, patientId: true } } } } },
    });
    if (!inst) throw new DicomError("Imagen no encontrada.", 404, "DICOM_NOT_FOUND");
    await requireCareAccess(actor, inst.series.study.patientId);
    try {
      const result = anonymizeDicom(await readWhole(inst.storageKey, inst.storageProvider));
      await AuditService.record({
        clinicId: actor.clinicId,
        actorId: actor.userId,
        module: "ficha",
        action: "dicom_export_anonymized",
        entityType: "patient",
        entityId: inst.series.study.patientId,
        summary: `Exportó una imagen DICOM anonimizada${result.burnedIn ? " (la imagen trae datos en los píxeles)" : ""}`,
      });
      return result;
    } catch (e) {
      if (e instanceof AnonymizeError) throw new DicomError(e.message, 422, "DICOM_ANON_FAILED");
      throw e;
    }
  },

  // ── Portal del paciente (solo lectura) ─────────────────────────────────────────────────────────────────────────
  async portalStudies(clinicId: string, patientId: string) {
    const rows = await prisma.imagingStudy.findMany({
      where: { clinicId, patientId, deletedAt: null, portalSharedAt: { not: null }, status: { in: ["READY", "PARTIAL"] } },
      orderBy: [{ studyDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      select: { id: true, description: true, studyDate: true, modalities: true, instanceCount: true, portalSharedAt: true },
    });
    return rows.map((r) => ({ ...r, studyDate: r.studyDate?.toISOString() ?? null, portalSharedAt: r.portalSharedAt!.toISOString() }));
  },

  async portalManifest(clinicId: string, patientId: string, studyId: string) {
    const study = await prisma.imagingStudy.findFirst({ where: { id: studyId, clinicId }, select: { id: true, patientId: true, description: true, studyDate: true, modalities: true, status: true, portalSharedAt: true, deletedAt: true } });
    if (!study || !portalCanSeeStudy(study, patientId)) throw new DicomError("Estudio no disponible.", 404, "DICOM_NOT_FOUND");
    const series = await prisma.imagingSeries.findMany({
      where: { studyId: study.id, instanceCount: { gt: 0 } },
      orderBy: [{ seriesNumber: "asc" }, { createdAt: "asc" }],
      select: { id: true, modality: true, description: true, seriesNumber: true, instances: { orderBy: [{ instanceNumber: "asc" }, { uploadedAt: "asc" }], select: { id: true, instanceNumber: true, frames: true } } },
    });
    return {
      id: study.id,
      description: study.description,
      studyDate: study.studyDate?.toISOString() ?? null,
      modalities: study.modalities,
      series: series.map((s) => ({ id: s.id, modality: s.modality, description: s.description, seriesNumber: s.seriesNumber, instances: s.instances.map((i) => ({ id: i.id, number: i.instanceNumber, frames: i.frames })) })),
    };
  },

  async portalInstance(clinicId: string, patientId: string, instanceId: string) {
    const inst = await prisma.imagingInstance.findFirst({
      where: { id: instanceId, series: { study: { clinicId } } },
      select: { storageKey: true, storageProvider: true, series: { select: { study: { select: { patientId: true, portalSharedAt: true, deletedAt: true, status: true } } } } },
    });
    if (!inst || !portalCanSeeStudy(inst.series.study, patientId)) throw new DicomError("Imagen no disponible.", 404, "DICOM_NOT_FOUND");
    return inst;
  },
};
