import { NextResponse } from "next/server";
import { logClinicalAccess } from "@/server/audit/clinicalAccess";
import { DicomService } from "@/server/imaging/DicomService";
import { actorOf, dicomError, dicomReader } from "@/server/imaging/dicomRoute";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PA18 · Series e imágenes del estudio para el visor. La apertura queda en el registro de accesos clínicos. */
export async function GET(_req: Request, props: { params: Promise<{ studyId: string }> }) {
  const params = await props.params;
  try {
    const session = await dicomReader();
    const study = await DicomService.manifest(actorOf(session), params.studyId);
    await logClinicalAccess(session, "imagenologia_dicom", { patient: study.patientId, study: study.id });
    return NextResponse.json({ ok: true, study }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return dicomError(error, "No se pudo abrir el estudio.");
  }
}
