import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { prisma } from "@/lib/prisma";
import { canSeeClinical } from "@/lib/navigation";
import { logClinicalAccess } from "@/server/audit/clinicalAccess";
import { imagingFileResponse, imagingFileSelect, loadImagingBytes } from "@/server/imaging/serveImaging";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * PA14 · Única puerta al archivo de un estudio de imagenología: sesión de la sede, permiso clínico, el estudio
 * tiene que ser de ese paciente y esa sede, y cada lectura queda en el registro de accesos clínicos.
 */
export async function GET(_req: Request, { params }: { params: { id: string; imagingId: string } }) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]);
    if (!canSeeClinical(session)) {
      return NextResponse.json({ ok: false, error: "No tienes permiso para ver imágenes clínicas." }, { status: 403 });
    }

    const row = await prisma.patientImaging.findFirst({
      where: { id: params.imagingId, patientId: params.id, clinicId: session.clinicId },
      select: imagingFileSelect,
    });
    if (!row) return NextResponse.json({ ok: false, error: "Estudio no encontrado." }, { status: 404 });

    const file = await loadImagingBytes(row);
    if (!file) return NextResponse.json({ ok: false, error: "Este estudio no tiene archivo." }, { status: 404 });

    await logClinicalAccess(session, "imagenologia_archivo", { patient: params.id, imaging: row.id });
    return imagingFileResponse(file, row.studyName);
  } catch (error) {
    return apiError(error, "No se pudo abrir el archivo del estudio.");
  }
}
