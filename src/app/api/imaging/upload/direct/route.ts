import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAction } from "@/server/auth/requireAction";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { actorOf, dicomError } from "@/server/imaging/dicomRoute";
import { MAX_IMAGING_BYTES, TOO_BIG_MESSAGE } from "@/server/imaging/fileSignature";
import { PatientImagingService } from "@/server/imaging/PatientImagingService";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

async function uploader(patientId: string) {
  const session = await requireClinicSession();
  requireRole(session, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]);
  requireAction(session, "PATIENTS", "edit");
  const patient = await prisma.patient.findFirst({ where: { id: patientId, clinicId: session.clinicId }, select: { id: true } });
  return patient ? { ...actorOf(session), canSeeClinical: false } : null;
}
const missing = () => NextResponse.json({ ok: false, error: "Paciente no encontrado." }, { status: 404 });

/** Permiso para subir directo un PDF que no cabe en una petición al servidor. */
export async function POST(req: Request) {
  try {
    const parsed = z.object({ patientId: z.string().min(1).max(64), sizeBytes: z.number().int().positive() }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Faltan datos del archivo." }, { status: 400 });
    if (parsed.data.sizeBytes > MAX_IMAGING_BYTES) return NextResponse.json({ ok: false, error: TOO_BIG_MESSAGE }, { status: 413 });
    const actor = await uploader(parsed.data.patientId);
    if (!actor) return missing();
    return NextResponse.json({ ok: true, ...(await PatientImagingService.startPdf(actor, parsed.data.patientId, parsed.data.sizeBytes)) });
  } catch (error) {
    return dicomError(error, "No se pudo preparar la subida.");
  }
}

/** Revisa el PDF ya subido (tipo y tamaño reales) y lo acepta. */
export async function PUT(req: Request) {
  try {
    const parsed = z.object({ patientId: z.string().min(1).max(64), storageKey: z.string().min(1).max(300), reservationId: z.string().min(1).max(64) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Faltan datos del archivo." }, { status: 400 });
    const actor = await uploader(parsed.data.patientId);
    if (!actor) return missing();
    return NextResponse.json({ ok: true, file: await PatientImagingService.finishPdf(actor, parsed.data.patientId, parsed.data) }, { status: 201 });
  } catch (error) {
    return dicomError(error, "No se pudo revisar el archivo.");
  }
}
