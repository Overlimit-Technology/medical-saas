import { DicomService } from "@/server/imaging/DicomService";
import { openDicomStream } from "@/server/imaging/dicomStorage";
import { actorOf, dicomError, dicomReader } from "@/server/imaging/dicomRoute";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * PA18 · Única puerta a una imagen DICOM: sesión de la sede y permiso clínico. Se entrega en flujo (sin el tope
 * de 4,5 MB de las respuestas de Vercel) y sin caché compartida. La apertura del estudio ya quedó registrada.
 */
export async function GET(_req: Request, props: { params: Promise<{ instanceId: string }> }) {
  const params = await props.params;
  try {
    const session = await dicomReader();
    const inst = await DicomService.instanceFile(actorOf(session), params.instanceId);
    const file = await openDicomStream(inst.storageKey, inst.storageProvider);
    const headers: Record<string, string> = {
      "Content-Type": "application/dicom",
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Disposition": "inline; filename=\"imagen.dcm\"",
      "Referrer-Policy": "no-referrer",
    };
    if (file.length) headers["Content-Length"] = String(file.length);
    return new Response(file.body as BodyInit, { status: 200, headers });
  } catch (error) {
    return dicomError(error, "No se pudo abrir la imagen.");
  }
}
