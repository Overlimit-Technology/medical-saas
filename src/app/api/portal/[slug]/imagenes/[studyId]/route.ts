import { NextResponse } from "next/server";
import { requirePortalApi } from "@/server/portal/PortalService";
import { portalErrorResponse } from "@/server/portal/apiResponse";
import { DicomError } from "@/server/imaging/DicomService";
import { DicomReviewService } from "@/server/imaging/DicomReviewService";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PA18 · El paciente abre en su portal un estudio que la clínica compartió con él (solo lectura). */
export async function GET(
  _req: Request,
  props: { params: Promise<{ slug: string; studyId: string }> }
) {
  const params = await props.params;
  try {
    const ctx = await requirePortalApi(params.slug);
    const study = await DicomReviewService.portalManifest(ctx.clinic.clinicId, ctx.patient.id, params.studyId);
    return NextResponse.json({ ok: true, study }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof DicomError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return portalErrorResponse(error, "No se pudo abrir el estudio.");
  }
}
