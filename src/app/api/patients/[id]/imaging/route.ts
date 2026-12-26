import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { canPerform } from "@/lib/permissions";
import { canShareStudy } from "@/lib/imaging/viewerAnnotations";
import { prisma } from "@/lib/prisma";
import { canSeeClinical } from "@/lib/navigation";
import { logClinicalAccess } from "@/server/audit/clinicalAccess";
import { careOf } from "@/server/clinical/CareAccess";
import { storageKeyBelongsTo } from "@/server/imaging/fileSignature";
import { hasImagingFile } from "@/server/imaging/serveImaging";
import { ImagingReadingService } from "@/server/imaging/ImagingReadingService";
import { PatientImagingService } from "@/server/imaging/PatientImagingService";
import { acceptThumb } from "@/lib/imaging/thumbnail";
import { encryptField } from "@/server/security/fieldCrypto";
import { StorageService } from "@/server/storage/StorageService";
import { IMAGING_KINDS } from "@/server/imaging/fileSignature";
import { PHOTO_CONSENT_CODE, PHOTO_CONSENT_MESSAGE, hasPhotoConsent } from "@/server/consents/PhotoConsent";

const createSchema = z.object({
  studyName: z.string().min(1),
  /** Quién lo agregó. Si no viene, el nombre de quien tiene la sesión. */
  doctorName: z.string().min(1).max(120).optional(),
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
  /** Miniatura JPG que dibuja el navegador: la galería no baja la foto completa. */
  thumbnail: z.string().max(100_000).nullable().optional(),
  /** Informe en PDF que venía en el CD: el estudio al que pertenece. */
  reportOfStudyId: z.string().max(40).nullable().optional(),
  /** El paciente lo ve en su portal. Lo decide quien puede leer la ficha. */
  shared: z.boolean().optional(),
});

export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]);

    const rows = await prisma.patientImaging.findMany({
      where: { patientId: params.id, clinicId: session.clinicId, removedAt: null },
      orderBy: { studiedAt: "desc" },
      omit: { thumbnail: true },
    });
    // El informe del CD no es una imagen aparte: va con su estudio.
    const present = new Set(rows.map((r) => r.imagingStudyId).filter(Boolean));
    const reports = new Map(rows.filter((r) => r.reportOfStudyId && present.has(r.reportOfStudyId)).map((r) => [r.reportOfStudyId!, r]));
    const items = rows.filter((r) => !r.reportOfStudyId || !present.has(r.reportOfStudyId));

    // PA18: resumen de los estudios DICOM (modalidad, series e imágenes) para la lista.
    const studyIds = items.map((i) => i.imagingStudyId).filter((x): x is string => Boolean(x));
    const studies = studyIds.length
      ? await prisma.imagingStudy.findMany({
          where: { id: { in: studyIds }, clinicId: session.clinicId, deletedAt: null },
          select: { id: true, modalities: true, description: true, seriesCount: true, instanceCount: true, status: true, portalSharedAt: true },
        })
      : [];
    const studyById = new Map(studies.map((s) => [s.id, s]));

    // PA14: nunca se entrega la dirección real del archivo; solo la ruta autenticada que lo sirve.
    const file = (item: (typeof rows)[number]) => (hasImagingFile(item) ? `/api/patients/${params.id}/imaging/${item.id}/file` : null);
    const shape = (item: (typeof items)[number], restricted: boolean, readings?: Awaited<ReturnType<typeof ImagingReadingService.latest>>) => ({
      imagingStudyId: item.imagingStudyId,
      dicom: item.imagingStudyId && studyById.get(item.imagingStudyId)
        ? (({ modalities, seriesCount, instanceCount, status, portalSharedAt }) => ({ modalities, seriesCount, instanceCount, status, shared: Boolean(portalSharedAt) }))(studyById.get(item.imagingStudyId)!)
        : null,
      reading: readings?.get(item.id) ?? null,
      reportUrl: !restricted && item.imagingStudyId && reports.has(item.imagingStudyId) ? file(reports.get(item.imagingStudyId)!) : null,
      id: item.id,
      studyName: item.studyName,
      doctorName: item.doctorName,
      status: item.status,
      studiedAt: item.studiedAt,
      hasFile: hasImagingFile(item),
      mimeType: restricted ? null : item.mimeType,
      imageUrl: restricted ? null : file(item),
      observation: restricted ? null : item.observation,
      kind: item.kind,
      zone: restricted ? null : item.zone,
      treatmentPlanId: item.treatmentPlanId,
      appointmentId: item.appointmentId,
      clinicalVisitId: item.clinicalVisitId,
      /** El paciente lo ve en su portal. */
      shared: item.imagingStudyId ? Boolean(studyById.get(item.imagingStudyId)?.portalSharedAt) : Boolean(item.sharedAt),
      mine: item.uploadedById === session.userId,
    });

    // Sin permiso clínico, o sin atender a esta persona: solo la lista (nombre, fecha, quién lo subió, estado), sin
    // imagen ni observación.
    const edit = canPerform(session, "PATIENTS", "edit");
    if (!canSeeClinical(session) || !(await careOf(session, params.id)).allowed) {
      return NextResponse.json({ ok: true, restricted: true, may: { edit, export: false, share: false, read: false }, items: items.map((item) => shape(item, true)) });
    }
    if (items.length) await logClinicalAccess(session, "imagenologia", { patient: params.id });
    const [readings, read] = await Promise.all([ImagingReadingService.latest(session.clinicId, items.map((i) => i.id)), ImagingReadingService.canWrite(session)]);
    // Lo que esta persona puede hacer aquí: la pantalla muestra solo esos botones.
    const may = { edit, export: canPerform(session, "PATIENTS", "export"), share: canShareStudy({ role: session.role, canSeeClinical: true }), read };
    return NextResponse.json({ ok: true, restricted: false, may, items: items.map((item) => shape(item, false, readings)) });
  } catch (error) {
    return apiError(error, "Error al cargar imagenología");
  }
}

export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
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
    const [reportOf, plan, appt, visit] = await Promise.all([
      d.reportOfStudyId ? prisma.imagingStudy.findFirst({ where: { id: d.reportOfStudyId, patientId: patient.id, clinicId: session.clinicId, deletedAt: null }, select: { id: true } }) : null,
      d.treatmentPlanId ? prisma.treatmentPlan.findFirst({ where: { id: d.treatmentPlanId, patientId: patient.id, clinicId: session.clinicId }, select: { id: true } }) : null,
      d.appointmentId ? prisma.appointment.findFirst({ where: { id: d.appointmentId, patientId: patient.id, clinicId: session.clinicId }, select: { id: true } }) : null,
      d.clinicalVisitId ? prisma.clinicalVisit.findFirst({ where: { id: d.clinicalVisitId, patientId: patient.id, clinicId: session.clinicId }, select: { id: true } }) : null,
    ]);
    if (d.reportOfStudyId && (!reportOf || file?.mimeType !== "application/pdf")) {
      return NextResponse.json({ ok: false, error: "El informe tiene que ser un PDF de un estudio de este paciente." }, { status: 400 });
    }
    if ((d.treatmentPlanId && !plan) || (d.appointmentId && !appt) || (d.clinicalVisitId && !visit)) {
      return NextResponse.json({ ok: false, error: "El tratamiento, la cita o la atención no son de este paciente." }, { status: 400 });
    }

    const thumb = acceptThumb(d.thumbnail);
    const item = await prisma.patientImaging.create({
      data: {
        clinicId: session.clinicId,
        patientId: params.id,
        studyName: parsed.data.studyName,
        doctorName: parsed.data.doctorName ?? (await PatientImagingService.nameOf(session.userId)),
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
        thumbnail: thumb ? encryptField(thumb) : null,
        reportOfStudyId: reportOf?.id ?? null,
        uploadedById: session.userId,
        sharedAt: d.shared && canSeeClinical(session) ? new Date() : null,
      },
      select: { id: true },
    });

    if (file) await StorageService.attach(session.clinicId, file.storageKey, { ownerType: "PatientImaging", ownerId: item.id });
    return NextResponse.json({ ok: true, item: { id: item.id } }, { status: 201 });
  } catch (error) {
    return apiError(error, "Error al guardar imagenología");
  }
}
