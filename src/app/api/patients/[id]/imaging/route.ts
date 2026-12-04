import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { prisma } from "@/lib/prisma";
import { canSeeClinical } from "@/lib/navigation";
import { logClinicalAccess } from "@/server/audit/clinicalAccess";
import { storageKeyBelongsTo } from "@/server/imaging/fileSignature";
import { hasImagingFile } from "@/server/imaging/serveImaging";
import { StorageService } from "@/server/storage/StorageService";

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
});

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]);

    const items = await prisma.patientImaging.findMany({
      where: { patientId: params.id, clinicId: session.clinicId },
      orderBy: { studiedAt: "desc" },
    });

    // PA14: nunca se entrega la dirección real del archivo; solo la ruta autenticada que lo sirve.
    const shape = (item: (typeof items)[number], restricted: boolean) => ({
      id: item.id,
      studyName: item.studyName,
      doctorName: item.doctorName,
      status: item.status,
      studiedAt: item.studiedAt,
      hasFile: hasImagingFile(item),
      mimeType: restricted ? null : item.mimeType,
      imageUrl: !restricted && hasImagingFile(item) ? `/api/patients/${params.id}/imaging/${item.id}/file` : null,
      observation: restricted ? null : item.observation,
    });

    // Sin permiso clínico: solo la lista (nombre, fecha, quién lo subió, estado), sin imagen ni observación.
    if (!canSeeClinical(session)) {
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
      },
    });

    if (file) await StorageService.attach(session.clinicId, file.storageKey, { ownerType: "PatientImaging", ownerId: item.id });
    return NextResponse.json({ ok: true, item: { id: item.id } }, { status: 201 });
  } catch (error) {
    return apiError(error, "Error al guardar imagenología");
  }
}
