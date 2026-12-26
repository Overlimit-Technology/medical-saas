import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { prisma } from "@/lib/prisma";
import { canPerform } from "@/lib/permissions";
import { AuditService } from "@/server/audit/AuditService";
import { canSeeClinical } from "@/lib/navigation";
import { logClinicalAccess } from "@/server/audit/clinicalAccess";
import { requireCareAccess } from "@/server/clinical/CareAccess";
import { imagingFileResponse, imagingFileSelect, loadImagingBytes } from "@/server/imaging/serveImaging";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * PA14 · Única puerta al archivo de un estudio de imagenología: sesión de la sede, permiso clínico, el estudio
 * tiene que ser de ese paciente y esa sede, y cada lectura queda en el registro de accesos clínicos.
 */
export async function GET(
  req: Request,
  props: { params: Promise<{ id: string; imagingId: string }> }
) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]);
    if (!canSeeClinical(session)) {
      return NextResponse.json({ ok: false, error: "No tienes permiso para ver imágenes clínicas." }, { status: 403 });
    }

    // PA14: descargar (no solo ver) exige el permiso de exportar y queda en el Historial.
    const download = new URL(req.url).searchParams.get("download") === "1";
    if (download && !canPerform(session, "PATIENTS", "export")) {
      return NextResponse.json({ ok: false, error: "No tienes permiso para descargar archivos de la ficha." }, { status: 403 });
    }

    const row = await prisma.patientImaging.findFirst({
      where: { id: params.imagingId, patientId: params.id, clinicId: session.clinicId, removedAt: null },
      select: imagingFileSelect,
    });
    if (!row) return NextResponse.json({ ok: false, error: "Estudio no encontrado." }, { status: 404 });

    await requireCareAccess(session, params.id);

    const file = await loadImagingBytes(row);
    if (!file) return NextResponse.json({ ok: false, error: "Este estudio no tiene archivo." }, { status: 404 });

    await logClinicalAccess(session, download ? "imagenologia_descarga" : "imagenologia_archivo", { patient: params.id, imaging: row.id });
    if (download) {
      await AuditService.record({
        clinicId: session.clinicId,
        actorId: session.userId,
        module: "datos",
        action: "imaging_downloaded",
        entityType: "patient",
        entityId: params.id,
        summary: `Descargó el archivo del estudio «${row.studyName}»`,
      });
    }
    return imagingFileResponse(file, row.studyName, download ? "attachment" : "inline");
  } catch (error) {
    return apiError(error, "No se pudo abrir el archivo del estudio.");
  }
}
