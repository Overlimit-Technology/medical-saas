import { DicomReviewService } from "@/server/imaging/DicomReviewService";
import { actorOf, dicomError, dicomReader } from "@/server/imaging/dicomRoute";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** PA18 · Descarga la imagen DICOM sin datos del paciente (encabezado anonimizado; queda en la auditoría). */
export async function GET(_req: Request, props: { params: Promise<{ instanceId: string }> }) {
  const params = await props.params;
  try {
    const session = await dicomReader();
    const { bytes, burnedIn } = await DicomReviewService.anonymizedInstance(actorOf(session), params.instanceId);
    return new Response(bytes as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": "application/dicom",
        "Content-Disposition": `attachment; filename="imagen-anonimizada.dcm"`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "X-Zs-Burned-In": burnedIn ? "1" : "0",
      },
    });
  } catch (error) {
    return dicomError(error, "No se pudo exportar la imagen.");
  }
}
