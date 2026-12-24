import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { prisma } from "@/lib/prisma";
import { canSeeClinical } from "@/lib/navigation";
import { logClinicalAccess } from "@/server/audit/clinicalAccess";
import { careOf } from "@/server/clinical/CareAccess";
import { storageKeyBelongsTo } from "@/server/imaging/fileSignature";
import { hasImagingFile } from "@/server/imaging/serveImaging";
import { StorageService } from "@/server/storage/StorageService";
import { IMAGING_KINDS } from "@/server/imaging/fileSignature";
import { PHOTO_CONSENT_CODE, PHOTO_CONSENT_MESSAGE, hasPhotoConsent } from "@/server/consents/PhotoConsent";

const createSchema = z.object({
  studyName: z.string().min(1),
  doctorName: z.string().min(1),
  status: z.enum(["pendiente", "completado"]).default("pendiente"),
  // PA14: el archivo se sube antes por /api/imaging/upload, que devuelve estos datos (nunca una URL pública).
  file: z
    .object({
      storageKey: z.string().min(1).max(300),
      storageProvider: z.enum(["cloudinary", "local"]),
      mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"]),
      sizeBytes: z.number().int().positive().max(25 * 1024 * 1024),
    })
    .nullable()
    .optional(),
  observation: z.string().nullable().optional(),
  studiedAt: z.string().optional(),
  // PA14: tipo, zona (fotos) y vínculos con el plan, la cita o la atención.
  kind: z.enum(IMAGING_KINDS).optional(),
  zone: z.string().trim().max(60).nullable().optional(),
  treatmentPlanId: z.string().max(40).nullable().optional(),
  appointmentId: z.string().max(40).nullable().optional(),
  clinicalVisitId: z.string().max(40).nullable().optional(),
});

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]);

    const items = await prisma.patientImaging.findMany({
      where: { patientId: params.id, clinicId: session.clinicId },
      orderBy: { studiedAt: "desc" },
    });

    // PA18: resumen de los estudios DICOM (modalidad, series e imágenes) para la lista.
    const studyIds = items.map((i) => i.imagingStudyId).filter((x): x is string => Boolean(x));
    const studies = studyIds.length
      ? await prisma.imagingStudy.findMany({
          where: { id: { in: studyIds }, clinicId: session.clinicId, deletedAt: null },
          select: { id: true, modalities: true, seriesCount: true, instanceCount: true, status: true },
        })
      : [];
    const studyById = new Map(studies.map((s) => [s.id, s]));

    // PA14: nunca se entrega la dirección real del archivo; solo la ruta autenticada que lo sirve.
    const shape = (item: (typeof items)[number], restricted: boolean) => ({
      imagingStudyId: item.imagingStudyId,
      dicom: item.imagingStudyId && studyById.get(item.imagingStudyId)
        ? (({ modalities, seriesCount, instanceCount, status }) => ({ modalities, seriesCount, instanceCount, status }))(studyById.get(item.imagingStudyId)!)
        : null,
      id: item.id,
      studyName: item.studyName,
      doctorName: item.doctorName,
      status: item.status,
      studiedAt: item.studiedAt,
      hasFile: hasImagingFile(item),
      mimeType: restricted ? null : item.mimeType,
      imageUrl: !restricted && hasImagingFile(item) ? `/api/patients/${params.id}/imaging/${item.id}/file` : null,
      observation: restricted ? null : item.observation,
      kind: item.kind,
      zone: restricted ? null : item.zone,
      treatmentPlanId: item.treatmentPlanId,
      appointmentId: item.appointmentId,
      clinicalVisitId: item.clinicalVisitId,
    });

    // Sin permiso clínico, o sin atender a esta persona: solo la lista (nombre, fecha, quién lo subió, estado), sin
    // imagen ni observación.
    if (!canSeeClinical(session) || !(await careOf(session, params.id)).allowed) {
      return NextResponse.json({ ok: true, restricted: true, items: items.map((item) => shape(item, true)) });
    }
    if (items.length) await logClinicalAccess(session, "imagenologia", { patient: params.id });
    return NextResponse.json({ ok: true, restricted: false, items: items.map((item) => shape(item, false)) });
  } catch (error) {
    return apiError(error, "Error al cargar imagenología");
  }
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "PATIENTS", "edit");
    requireRole(session, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]);

    const body = await req.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    }

    const patient = await prisma.patient.findFirst({
      where: { id: params.id, clinicId: session.clinicId },
      select: { id: true },
    });
    if (!patient) {
      return NextResponse.json({ ok: false, error: "Paciente no encontrado." }, { status: 404 });
    }

    const file = parsed.data.file ?? null;
    if (file && !storageKeyBelongsTo(file.storageKey, session.clinicId, patient.id)) {
      return NextResponse.json({ ok: false, error: "El archivo no corresponde a este paciente." }, { status: 400 });
    }

    const d = parsed.data;
    const kind = d.kind ?? (file?.mimeType === "application/pdf" ? "EXAM_PDF" : "XRAY");
    if (kind === "PHOTO" && !(await hasPhotoConsent(session.clinicId, patient.id))) {
      return NextResponse.json({ ok: false, code: PHOTO_CONSENT_CODE, error: PHOTO_CONSENT_MESSAGE }, { status: 409 });
    }
    // Los vínculos tienen que ser de este paciente y esta sede.
    const [plan, appt, visit] = await Promise.all([
      d.treatmentPlanId ? prisma.treatmentPlan.findFirst({ where: { id: d.treatmentPlanId, patientId: patient.id, clinicId: session.clinicId }, select: { id: true } }) : null,
      d.appointmentId ? prisma.appointment.findFirst({ where: { id: d.appointmentId, patientId: patient.id, clinicId: session.clinicId }, select: { id: true } }) : null,
      d.clinicalVisitId ? prisma.clinicalVisit.findFirst({ where: { id: d.clinicalVisitId, patientId: patient.id, clinicId: session.clinicId }, select: { id: true } }) : null,
    ]);
    if ((d.treatmentPlanId && !plan) || (d.appointmentId && !appt) || (d.clinicalVisitId && !visit)) {
      return NextResponse.json({ ok: false, error: "El tratamiento, la cita o la atención no son de este paciente." }, { status: 400 });
    }

    const item = await prisma.patientImaging.create({
      data: {
        clinicId: session.clinicId,
        patientId: params.id,
        studyName: parsed.data.studyName,
        doctorName: parsed.data.doctorName,
        status: parsed.data.status,
        imageUrl: null,
        storageKey: file?.storageKey ?? null,
        storageProvider: file?.storageProvider ?? null,
        mimeType: file?.mimeType ?? null,
        sizeBytes: file?.sizeBytes ?? null,
        observation: parsed.data.observation ?? null,
        studiedAt: parsed.data.studiedAt ? new Date(parsed.data.studiedAt) : new Date(),
        kind,
        zone: kind === "PHOTO" ? d.zone?.trim() || null : null,
        treatmentPlanId: plan?.id ?? null,
        appointmentId: appt?.id ?? null,
        clinicalVisitId: visit?.id ?? null,
      },
    });

    if (file) await StorageService.attach(session.clinicId, file.storageKey, { ownerType: "PatientImaging", ownerId: item.id });
    return NextResponse.json({ ok: true, item: { id: item.id } }, { status: 201 });
  } catch (error) {
    return apiError(error, "Error al guardar imagenología");
  }
}
