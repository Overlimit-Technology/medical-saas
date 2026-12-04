import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { prisma } from "@/lib/prisma";
import { MAX_IMAGING_BYTES, TOO_BIG_MESSAGE, validateImagingFile } from "@/server/imaging/fileSignature";
import { putImagingFile } from "@/server/imaging/imagingStorage";
import { StorageFullError, StorageService, storageFullBody } from "@/server/storage/StorageService";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * PA14 · Sube un archivo de imagenología a la carpeta PRIVADA del paciente (`clinics/{sede}/patients/{paciente}`).
 * El tipo se valida por la firma de bytes (JPG, PNG, WebP o PDF; HEIC se rechaza con instrucciones) y el tamaño
 * (25 MB). Devuelve los datos de almacenamiento, nunca una URL: el archivo se lee por la ruta autenticada.
 */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]);
    requireAction(session, "PATIENTS", "edit");

    const declared = Number(req.headers.get("content-length") ?? 0);
    if (declared > MAX_IMAGING_BYTES + 1024 * 1024) {
      return NextResponse.json({ ok: false, error: TOO_BIG_MESSAGE }, { status: 413 });
    }

    const formData = await req.formData();
    const file = formData.get("file");
    const patientId = String(formData.get("patientId") ?? "").trim();
    if (!(file instanceof File)) {
      return NextResponse.json({ ok: false, error: "Archivo no válido." }, { status: 400 });
    }
    if (!patientId) {
      return NextResponse.json({ ok: false, error: "Falta el paciente." }, { status: 400 });
    }

    // El paciente tiene que ser de la sede activa: si no, 404 (no se revela si existe en otra).
    const patient = await prisma.patient.findFirst({ where: { id: patientId, clinicId: session.clinicId }, select: { id: true } });
    if (!patient) {
      return NextResponse.json({ ok: false, error: "Paciente no encontrado." }, { status: 404 });
    }

    if (file.size > MAX_IMAGING_BYTES) {
      return NextResponse.json({ ok: false, error: TOO_BIG_MESSAGE }, { status: 413 });
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const check = validateImagingFile(buffer);
    if (!check.ok) return NextResponse.json({ ok: false, error: check.error }, { status: check.status });

    // PS04: reserva el espacio antes de subir; si la subida falla, la reserva se libera.
    const reservationId = await StorageService.reserve({ clinicId: session.clinicId, category: "IMAGING", sizeBytes: buffer.length, patientId: patient.id, uploadedById: session.userId });
    let stored: Awaited<ReturnType<typeof putImagingFile>>;
    try {
      stored = await putImagingFile({ buffer, type: check.type, clinicId: session.clinicId, patientId: patient.id });
    } catch (error) {
      await StorageService.release(reservationId);
      throw error;
    }
    await StorageService.commit(reservationId, stored, { userId: session.userId, role: session.role });
    return NextResponse.json({ ok: true, file: stored }, { status: 201 });
  } catch (error) {
    if (error instanceof StorageFullError) return NextResponse.json(storageFullBody(error), { status: error.status });
    return apiError(error, "No se pudo subir el archivo de imagenología.");
  }
}
