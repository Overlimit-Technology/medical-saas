import { NextResponse } from "next/server";
import { DicomService, finishSchema } from "@/server/imaging/DicomService";
import { actorOf, dicomError, dicomWriter } from "@/server/imaging/dicomRoute";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PA18 · Cierra la importación: totales, espacio usado y la fila en Documentos. */
export async function POST(req: Request, props: { params: Promise<{ studyId: string }> }) {
  const params = await props.params;
  try {
    const session = await dicomWriter();
    const input = finishSchema.parse(await req.json().catch(() => ({})));
    const result = await DicomService.finish(actorOf(session), params.studyId, input);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return dicomError(error, "No se pudo cerrar la importación.");
  }
}
