import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { DICOM_MAX_INSTANCE_BYTES, DICOM_MAX_INSTANCES } from "@/lib/imaging/dicomPaths";
import { dicomDateToIso, isDicomUid, isViewableSopClass, parseDicomHeader } from "@/lib/imaging/dicomHeader";
import { scorePatientMatch, type MatchDetail } from "@/lib/imaging/dicomMatch";
import { AuditService } from "@/server/audit/AuditService";
import { requireCareAccess } from "@/server/clinical/CareAccess";
import { decryptField, encryptField } from "@/server/security/fieldCrypto";
import { StorageService } from "@/server/storage/StorageService";
import { openThumb } from "@/server/imaging/thumbs";
import { deleteDicomFile, dicomProvider, dicomStorageKey, dicomStudyFolder, dicomUploadTicket, readDicomHead } from "@/server/imaging/dicomStorage";

/**
 * PA18 · Importación de estudios DICOM en tres pasos, siempre del navegador al almacenamiento privado:
 *
 *   1. `start`: verifica al paciente (puntaje calculado aquí, no el del navegador), reserva el espacio total y crea
 *      el estudio (o reutiliza uno de la sede con el mismo StudyInstanceUID, para «agregar las que faltan»).
 *   2. `tickets` + subida + `confirm`: cada instancia se sube a su ruta fija y el servidor lee su encabezado ya
 *      guardado antes de registrarla (DICM, SOP Class permitida, UIDs del estudio, serie e instancia).
 *   3. `finish`: totales del estudio, confirma el espacio usado y deja la fila en la lista de Documentos.
 */

type Actor = { userId: string; clinicId: string; role: string };

export class DicomError extends Error {
  constructor(message: string, readonly status: number, readonly code: string, readonly extra: Record<string, unknown> = {}) {
    super(message);
    this.name = "DicomError";
  }
}

const uid = z.string().refine(isDicomUid, "UID DICOM inválido.");
const short = (n: number) => z.string().trim().max(n).nullable().optional();

export const startSchema = z.object({
  patientId: z.string().min(1).max(40),
  source: z.enum(["FOLDER", "ZIP", "DRAG_DROP", "FILES"]),
  studyInstanceUid: uid,
  accessionNumber: short(64),
  description: short(200),
  studyDate: short(8),
  institution: short(120),
  modalities: z.array(z.string().trim().max(16)).max(10).default([]),
  dicomPatient: z.object({
    name: short(200),
    id: short(64),
    otherIds: z.array(z.string().max(64)).max(10).default([]),
    birthDate: short(8),
    sex: short(16),
  }),
  totalBytes: z.number().int().positive(),
  instanceCount: z.number().int().positive().max(DICOM_MAX_INSTANCES),
  overrideReason: z.string().trim().max(500).nullable().optional(),
  appointmentId: z.string().max(40).nullable().optional(),
  clinicalVisitId: z.string().max(40).nullable().optional(),
});

export const ticketsSchema = z.object({
  items: z.array(z.object({ seriesUid: uid, sopUid: uid, sizeBytes: z.number().int().positive().max(DICOM_MAX_INSTANCE_BYTES) })).min(1).max(100),
});

export const confirmSchema = z.object({ items: z.array(z.object({ seriesUid: uid, sopUid: uid })).min(1).max(50) });

export const finishSchema = z.object({ reservationId: z.string().max(40).nullable().optional(), failed: z.number().int().min(0).default(0) });

async function loadStudy(actor: Actor, studyId: string) {
  const study = await prisma.imagingStudy.findFirst({ where: { id: studyId, clinicId: actor.clinicId, deletedAt: null } });
  if (!study) throw new DicomError("Estudio no encontrado.", 404, "DICOM_NOT_FOUND");
  return study;
}

function keyFor(study: { clinicId: string; patientId: string; studyInstanceUid: string }, seriesUid: string, sopUid: string) {
  return dicomStorageKey({ clinicId: study.clinicId, patientId: study.patientId, studyUid: study.studyInstanceUid, seriesUid, sopUid });
}

export const DicomService = {
  async start(actor: Actor, input: z.infer<typeof startSchema>, actorName: string) {
    const patient = await prisma.patient.findFirst({
      where: { id: input.patientId, clinicId: actor.clinicId },
      select: { id: true, run: true, firstName: true, lastName: true, secondLastName: true, birthDate: true, gender: true },
    });
    if (!patient) throw new DicomError("Paciente no encontrado.", 404, "PATIENT_NOT_FOUND");

    const match: MatchDetail = scorePatientMatch(
      { name: input.dicomPatient.name ?? null, id: input.dicomPatient.id ?? null, otherIds: input.dicomPatient.otherIds, birthDate: input.dicomPatient.birthDate ?? null, sex: input.dicomPatient.sex ?? null },
      patient,
    );
    const reason = input.overrideReason?.trim() || null;
    if (match.level === "block" && (!reason || reason.length < 10)) {
      throw new DicomError(
        "Los datos del estudio no coinciden con este paciente. Si estás seguro de que es suyo, elige «Es este paciente» y escribe el motivo.",
        409,
        "DICOM_MATCH_BLOCKED",
        { match },
      );
    }

    const existing = await prisma.imagingStudy.findUnique({
      where: { clinicId_studyInstanceUid: { clinicId: actor.clinicId, studyInstanceUid: input.studyInstanceUid } },
      select: { id: true, patientId: true, deletedAt: true },
    });
    if (existing && !existing.deletedAt && existing.patientId !== patient.id) {
      throw new DicomError("Este estudio ya está en la ficha de otro paciente de la sede. Revisa que sea el paciente correcto.", 409, "DICOM_OTHER_PATIENT");
    }

    // Reserva el total antes de subir: si no alcanza, no se empieza (PS04).
    const reservationId = await StorageService.reserve({ clinicId: actor.clinicId, category: "DICOM", sizeBytes: input.totalBytes, patientId: patient.id, uploadedById: actor.userId });

    const studyDate = dicomDateToIso(input.studyDate);
    const dicomPatientEnc = encryptField(JSON.stringify(input.dicomPatient));
    const data = {
      accessionNumber: input.accessionNumber ?? null,
      modalities: Array.from(new Set(input.modalities.filter(Boolean))),
      description: input.description ?? null,
      studyDate: studyDate ? new Date(`${studyDate}T12:00:00.000Z`) : null,
      institution: input.institution ?? null,
      source: input.source,
      status: "UPLOADING",
      dicomPatientEnc,
      matchScore: match.score,
      matchConfirmedById: actor.userId,
      matchConfirmedAt: new Date(),
      matchOverrideReason: match.level === "block" ? reason : null,
      appointmentId: input.appointmentId ?? null,
      clinicalVisitId: input.clinicalVisitId ?? null,
    };
    let studyId: string;
    try {
      if (existing) {
        const s = await prisma.imagingStudy.update({ where: { id: existing.id }, data: { ...data, deletedAt: null }, select: { id: true } });
        studyId = s.id;
      } else {
        const s = await prisma.imagingStudy.create({
          data: { ...data, clinicId: actor.clinicId, patientId: patient.id, studyInstanceUid: input.studyInstanceUid, uploadedById: actor.userId },
          select: { id: true },
        });
        studyId = s.id;
      }
      await prisma.patientImaging.upsert({
        where: { imagingStudyId: studyId },
        create: {
          clinicId: actor.clinicId,
          patientId: patient.id,
          studyName: (input.description || "Estudio DICOM").slice(0, 200),
          doctorName: actorName || "Equipo",
          status: "pendiente",
          kind: "DICOM",
          studiedAt: data.studyDate ?? new Date(),
          imagingStudyId: studyId,
          uploadedById: actor.userId,
          appointmentId: data.appointmentId,
          clinicalVisitId: data.clinicalVisitId,
        },
        update: { status: "pendiente" },
      });
    } catch (error) {
      await StorageService.release(reservationId);
      throw error;
    }

    if (match.level === "block") {
      await AuditService.record({
        clinicId: actor.clinicId,
        actorId: actor.userId,
        module: "ficha",
        action: "imaging.match.override",
        summary: `Asoció un estudio DICOM con datos distintos a los de la ficha (puntaje ${match.score})`,
        entityType: "patient",
        entityId: patient.id,
        detail: `motivo=${reason}`,
        security: true,
      });
    }

    const existingSops = existing
      ? (await prisma.imagingInstance.findMany({ where: { series: { studyId } }, select: { sopInstanceUid: true } })).map((x) => x.sopInstanceUid)
      : [];
    return { studyId, reservationId, provider: dicomProvider(), match, existingSops };
  },

  async tickets(actor: Actor, studyId: string, input: z.infer<typeof ticketsSchema>) {
    const study = await loadStudy(actor, studyId);
    const provider = dicomProvider();
    return input.items.map((item) => {
      const key = keyFor(study, item.seriesUid, item.sopUid);
      if (provider === "local") {
        const q = new URLSearchParams({ series: item.seriesUid, sop: item.sopUid });
        return { sopUid: item.sopUid, method: "PUT" as const, url: `/api/imaging/dicom/studies/${study.id}/uploads?${q.toString()}` };
      }
      const t = dicomUploadTicket(key);
      return { sopUid: item.sopUid, method: "POST" as const, url: t.url, fields: t.fields };
    });
  },

  /** Solo proveedor local: recibe los bytes (con el mismo control que se hace después de subir a Cloudinary). */
  async putLocal(actor: Actor, studyId: string, seriesUid: string, sopUid: string, bytes: Uint8Array) {
    if (dicomProvider() !== "local") throw new DicomError("Subida no disponible.", 400, "DICOM_DIRECT_ONLY");
    if (!isDicomUid(seriesUid) || !isDicomUid(sopUid)) throw new DicomError("UID DICOM inválido.", 400, "DICOM_BAD_UID");
    if (bytes.length > DICOM_MAX_INSTANCE_BYTES) throw new DicomError("La imagen supera el tamaño máximo.", 413, "DICOM_TOO_BIG");
    const study = await loadStudy(actor, studyId);
    const { putDicomLocal } = await import("@/server/imaging/dicomStorage");
    await putDicomLocal(keyFor(study, seriesUid, sopUid), bytes);
  },

  async confirm(actor: Actor, studyId: string, input: z.infer<typeof confirmSchema>) {
    const study = await loadStudy(actor, studyId);
    const provider = dicomProvider();
    const results: Array<{ sopUid: string; ok: boolean; error?: string }> = [];
    const seriesIds = new Map<string, string>();

    for (const item of input.items) {
      const key = keyFor(study, item.seriesUid, item.sopUid);
      try {
        const head = await readDicomHead(key, provider);
        if (!head) {
          results.push({ sopUid: item.sopUid, ok: false, error: "No llegó al almacenamiento." });
          continue;
        }
        const h = parseDicomHeader(head.bytes);
        const problem = !h
          ? "No es un archivo DICOM."
          : h.studyInstanceUid !== study.studyInstanceUid
            ? "Es de otro estudio."
            : h.seriesInstanceUid !== item.seriesUid || h.sopInstanceUid !== item.sopUid
              ? "Los identificadores no coinciden."
              : !isViewableSopClass(h.sopClassUid)
                ? "Este tipo de objeto DICOM no es una imagen."
                : null;
        if (problem || !h) {
          await deleteDicomFile(key, provider).catch(() => undefined);
          results.push({ sopUid: item.sopUid, ok: false, error: problem ?? "No es un archivo DICOM." });
          continue;
        }
        const size = head.size ?? head.bytes.length;
        let seriesId = seriesIds.get(item.seriesUid);
        if (!seriesId) {
          const s = await prisma.imagingSeries.upsert({
            where: { studyId_seriesInstanceUid: { studyId: study.id, seriesInstanceUid: item.seriesUid } },
            create: { studyId: study.id, seriesInstanceUid: item.seriesUid, modality: h.modality, description: h.seriesDescription, bodyPart: h.bodyPart, seriesNumber: h.seriesNumber },
            update: {},
            select: { id: true },
          });
          seriesId = s.id;
          seriesIds.set(item.seriesUid, seriesId);
        }
        try {
          await prisma.imagingInstance.create({
            data: {
              seriesId,
              sopInstanceUid: item.sopUid,
              sopClassUid: h.sopClassUid,
              transferSyntaxUid: h.transferSyntaxUid,
              instanceNumber: h.instanceNumber,
              rows: h.rows,
              columns: h.columns,
              frames: h.frames,
              storageKey: key,
              storageProvider: provider,
              sizeBytes: size,
            },
          });
        } catch (e) {
          // Ya estaba (reintento o «agregar las que faltan»): no es un error.
          if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
        }
        results.push({ sopUid: item.sopUid, ok: true });
      } catch (error) {
        console.error("[dicom] confirmar instancia", error);
        results.push({ sopUid: item.sopUid, ok: false, error: "No se pudo verificar la imagen." });
      }
    }
    return results;
  },

  async finish(actor: Actor, studyId: string, input: z.infer<typeof finishSchema>) {
    const study = await loadStudy(actor, studyId);
    const series = await prisma.imagingSeries.findMany({
      where: { studyId: study.id },
      select: { id: true, modality: true, _count: { select: { instances: true } } },
    });
    for (const s of series) await prisma.imagingSeries.update({ where: { id: s.id }, data: { instanceCount: s._count.instances } });
    const agg = await prisma.imagingInstance.aggregate({ where: { series: { studyId: study.id } }, _sum: { sizeBytes: true }, _count: { _all: true } });
    const instanceCount = agg._count._all;
    const totalBytes = Number(agg._sum.sizeBytes ?? 0);
    const status = instanceCount === 0 ? "FAILED" : input.failed > 0 ? "PARTIAL" : "READY";
    const modalities = Array.from(new Set([...study.modalities, ...series.map((s) => s.modality).filter((m): m is string => Boolean(m))]));

    await prisma.imagingStudy.update({
      where: { id: study.id },
      data: { status, seriesCount: series.filter((s) => s._count.instances > 0).length, instanceCount, sizeBytes: BigInt(totalBytes), modalities },
    });
    await prisma.patientImaging.updateMany({ where: { imagingStudyId: study.id }, data: { status: instanceCount > 0 ? "completado" : "pendiente" } });

    // Espacio: lo nuevo de esta importación = total del estudio - lo ya confirmado antes.
    if (input.reservationId) {
      const reservation = await prisma.storedFile.findFirst({ where: { id: input.reservationId, clinicId: actor.clinicId, status: "RESERVED" }, select: { id: true } });
      if (reservation) {
        const before = await prisma.storedFile.aggregate({
          where: { clinicId: actor.clinicId, ownerType: "ImagingStudy", ownerId: study.id, status: "COMMITTED" },
          _sum: { sizeBytes: true },
        });
        const added = totalBytes - Number(before._sum.sizeBytes ?? 0);
        if (added > 0) {
          await StorageService.commit(
            reservation.id,
            { storageKey: `${dicomStudyFolder({ clinicId: study.clinicId, patientId: study.patientId, studyUid: study.studyInstanceUid })}#${reservation.id}`, storageProvider: dicomProvider(), mimeType: "application/dicom", sizeBytes: added, ownerType: "ImagingStudy", ownerId: study.id },
            { userId: actor.userId, role: actor.role },
          );
        } else {
          await StorageService.release(reservation.id);
        }
      }
    }

    await AuditService.record({
      clinicId: actor.clinicId,
      actorId: actor.userId,
      module: "ficha",
      action: "dicom_imported",
      summary: `Importó un estudio DICOM (${instanceCount} imágenes${input.failed ? `, ${input.failed} con error` : ""})`,
      entityType: "patient",
      entityId: study.patientId,
    });
    return { status, instanceCount, seriesCount: series.length };
  },

  /** Lo que necesita el visor: series e instancias en orden, y el paciente del encabezado (solo con permiso clínico). */
  async manifest(actor: Actor, studyId: string) {
    const study = await loadStudy(actor, studyId);
    await requireCareAccess(actor, study.patientId);
    const [patient, row, report, series] = await Promise.all([
      prisma.patient.findFirst({ where: { id: study.patientId, clinicId: actor.clinicId }, select: { id: true, firstName: true, lastName: true, secondLastName: true, run: true } }),
      prisma.patientImaging.findUnique({ where: { imagingStudyId: study.id }, select: { id: true } }),
      prisma.patientImaging.findFirst({ where: { clinicId: actor.clinicId, patientId: study.patientId, reportOfStudyId: study.id, removedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true } }),
      prisma.imagingSeries.findMany({
        where: { studyId: study.id, instanceCount: { gt: 0 } },
        orderBy: [{ seriesNumber: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          modality: true,
          description: true,
          bodyPart: true,
          seriesNumber: true,
          thumbnail: true,
          instances: { orderBy: [{ instanceNumber: "asc" }, { uploadedAt: "asc" }], select: { id: true, instanceNumber: true, frames: true, rows: true, columns: true } },
        },
      }),
    ]);
    let dicomPatient: unknown = null;
    try {
      dicomPatient = study.dicomPatientEnc ? JSON.parse(decryptField(study.dicomPatientEnc)) : null;
    } catch {
      dicomPatient = null;
    }
    return {
      id: study.id,
      patientId: study.patientId,
      patientName: patient ? [patient.firstName, patient.lastName, patient.secondLastName].filter(Boolean).join(" ") : "",
      patientRun: patient?.run ?? null,
      description: study.description,
      studyDate: study.studyDate,
      modalities: study.modalities,
      institution: study.institution,
      status: study.status,
      matchScore: study.matchScore,
      dicomPatient,
      /** Fila de la ficha (para la lectura) y el informe que venía en el CD. */
      imagingId: row?.id ?? null,
      reportUrl: report ? `/api/patients/${study.patientId}/imaging/${report.id}/file` : null,
      series: series.map((s) => ({
        id: s.id,
        modality: s.modality,
        description: s.description,
        bodyPart: s.bodyPart,
        seriesNumber: s.seriesNumber,
        thumb: openThumb(s.thumbnail),
        instances: s.instances.map((i) => ({ id: i.id, number: i.instanceNumber, frames: i.frames, rows: i.rows, columns: i.columns })),
      })),
    };
  },

  async instanceFile(actor: Actor, instanceId: string) {
    const inst = await prisma.imagingInstance.findFirst({
      where: { id: instanceId, series: { study: { clinicId: actor.clinicId, deletedAt: null } } },
      select: { storageKey: true, storageProvider: true, series: { select: { study: { select: { patientId: true } } } } },
    });
    if (!inst) throw new DicomError("Imagen no encontrada.", 404, "DICOM_NOT_FOUND");
    await requireCareAccess(actor, inst.series.study.patientId);
    return inst;
  },
};
