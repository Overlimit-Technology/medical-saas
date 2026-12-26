import { NextResponse } from "next/server";
import { requirePortalApi } from "@/server/portal/PortalService";
import { portalErrorResponse } from "@/server/portal/apiResponse";
import { DicomError } from "@/server/imaging/DicomService";
import { openDicomStream } from "@/server/imaging/dicomStorage";
import { DicomReviewService } from "@/server/imaging/DicomReviewService";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** PA18 · Imagen de un estudio compartido, solo para el paciente dueño y mientras siga compartido. */
export async function GET(
  _req: Request,
  props: { params: Promise<{ slug: string; instanceId: string }> }
) {
  const params = await props.params;
  try {
    const ctx = await requirePortalApi(params.slug);
    const inst = await DicomReviewService.portalInstance(ctx.clinic.clinicId, ctx.patient.id, params.instanceId);
    const file = await openDicomStream(inst.storageKey, inst.storageProvider);
    const headers: Record<string, string> = {
      "Content-Type": "application/dicom",
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Referrer-Policy": "no-referrer",
    };
    if (file.length) headers["Content-Length"] = String(file.length);
    return new Response(file.body as BodyInit, { status: 200, headers });
  } catch (error) {
    if (error instanceof DicomError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return portalErrorResponse(error, "No se pudo abrir la imagen.");
  }
}
