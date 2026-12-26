import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePortalApi } from "@/server/portal/PortalService";
import { portalErrorResponse } from "@/server/portal/apiResponse";
import { imagingFileResponse, imagingFileSelect, loadImagingBytes } from "@/server/imaging/serveImaging";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PA14 · El paciente ve SUS estudios desde el portal: los de su ficha en esa sede que el equipo decidió mostrarle. */
export async function GET(_req: Request, props: { params: Promise<{ slug: string; id: string }> }) {
  const params = await props.params;
  try {
    const ctx = await requirePortalApi(params.slug);
    const row = await prisma.patientImaging.findFirst({
      where: { id: params.id, patientId: ctx.patient.id, clinicId: ctx.clinic.clinicId, sharedAt: { not: null }, removedAt: null },
      select: imagingFileSelect,
    });
    if (!row) return NextResponse.json({ ok: false, error: "Documento no encontrado." }, { status: 404 });
    const file = await loadImagingBytes(row);
    if (!file) return NextResponse.json({ ok: false, error: "Este documento aún no tiene archivo." }, { status: 404 });
    return imagingFileResponse(file, row.studyName);
  } catch (error) {
    return portalErrorResponse(error, "No se pudo abrir el documento.");
  }
}
