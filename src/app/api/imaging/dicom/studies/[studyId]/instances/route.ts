import { NextResponse } from "next/server";
import { DicomService, confirmSchema } from "@/server/imaging/DicomService";
import { actorOf, dicomError, dicomWriter } from "@/server/imaging/dicomRoute";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** PA18 · Confirma instancias ya subidas: el servidor lee su encabezado guardado antes de registrarlas. */
export async function POST(req: Request, props: { params: Promise<{ studyId: string }> }) {
  const params = await props.params;
  try {
    const session = await dicomWriter();
    const input = confirmSchema.parse(await req.json());
    const results = await DicomService.confirm(actorOf(session), params.studyId, input);
    return NextResponse.json({ ok: true, results });
  } catch (error) {
    return dicomError(error, "No se pudieron confirmar las imágenes.");
  }
}
