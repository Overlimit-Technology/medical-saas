import { NextResponse } from "next/server";
import { DicomService, ticketsSchema } from "@/server/imaging/DicomService";
import { actorOf, dicomError, dicomWriter } from "@/server/imaging/dicomRoute";
import { DICOM_MAX_INSTANCE_BYTES } from "@/lib/imaging/dicomPaths";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PA18 · Permisos de subida por lote: firma directa a Cloudinary, o la ruta propia con almacenamiento local. */
export async function POST(req: Request, props: { params: Promise<{ studyId: string }> }) {
  const params = await props.params;
  try {
    const session = await dicomWriter();
    const input = ticketsSchema.parse(await req.json());
    const tickets = await DicomService.tickets(actorOf(session), params.studyId, input);
    return NextResponse.json({ ok: true, tickets });
  } catch (error) {
    return dicomError(error, "No se pudieron preparar las subidas.");
  }
}

/** Solo con IMAGING_STORAGE=local (desarrollo y pruebas): recibe los bytes de una instancia. */
export async function PUT(req: Request, props: { params: Promise<{ studyId: string }> }) {
  const params = await props.params;
  try {
    const session = await dicomWriter();
    const url = new URL(req.url);
    const declared = Number(req.headers.get("content-length") ?? 0);
    if (declared > DICOM_MAX_INSTANCE_BYTES) return NextResponse.json({ ok: false, error: "La imagen supera el tamaño máximo." }, { status: 413 });
    const bytes = new Uint8Array(await req.arrayBuffer());
    await DicomService.putLocal(actorOf(session), params.studyId, url.searchParams.get("series") ?? "", url.searchParams.get("sop") ?? "", bytes);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return dicomError(error, "No se pudo subir la imagen.");
  }
}
