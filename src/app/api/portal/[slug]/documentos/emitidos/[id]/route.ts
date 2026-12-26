import { NextResponse } from "next/server";
import { requirePortalApi } from "@/server/portal/PortalService";
import { portalErrorResponse } from "@/server/portal/apiResponse";
import { DocumentError, PatientDocumentsService } from "@/server/documents/PatientDocumentsService";
import { pdfResponse } from "@/server/documents/documentsHttp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PA07 · El paciente ve en su portal los documentos que la clínica publicó para él (solo los suyos). */
export async function GET(_req: Request, props: { params: Promise<{ slug: string; id: string }> }) {
  const params = await props.params;
  try {
    const ctx = await requirePortalApi(params.slug);
    const { row, buffer } = await PatientDocumentsService.portalFile(ctx.clinic.clinicId, ctx.patient.id, params.id);
    return pdfResponse(buffer, row.title);
  } catch (error) {
    if (error instanceof DocumentError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return portalErrorResponse(error, "No se pudo abrir el documento.");
  }
}
