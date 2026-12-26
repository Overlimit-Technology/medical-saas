import { NextResponse } from "next/server";
import { z } from "zod";
import { DicomReviewService } from "@/server/imaging/DicomReviewService";
import { actorOf, dicomError, dicomReader } from "@/server/imaging/dicomRoute";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type P = { params: Promise<{ studyId: string }> };

/** PA18 · Mediciones y anotaciones guardadas del estudio, con autor y fecha. */
export async function GET(_req: Request, props: P) {
  const params = await props.params;
  try {
    const session = await dicomReader();
    return NextResponse.json({ ok: true, items: await DicomReviewService.annotations(actorOf(session), params.studyId) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return dicomError(error, "No se pudieron cargar las mediciones.");
  }
}

/** Crea o actualiza una medición (por su annotationUID). Solo quien la hizo o un administrador la cambia. */
export async function PUT(req: Request, props: P) {
  const params = await props.params;
  try {
    const session = await dicomReader();
    const parsed = z.object({ seriesId: z.string().min(1).max(40), annotation: z.record(z.string(), z.unknown()) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Medición inválida." }, { status: 400 });
    return NextResponse.json({ ok: true, item: await DicomReviewService.saveAnnotation(actorOf(session), params.studyId, parsed.data) });
  } catch (error) {
    return dicomError(error, "No se pudo guardar la medición.");
  }
}

export async function DELETE(req: Request, props: P) {
  const params = await props.params;
  try {
    const session = await dicomReader();
    const uid = new URL(req.url).searchParams.get("uid") ?? "";
    if (!uid) return NextResponse.json({ ok: false, error: "Falta la medición." }, { status: 400 });
    return NextResponse.json({ ok: true, ...(await DicomReviewService.deleteAnnotation(actorOf(session), params.studyId, uid)) });
  } catch (error) {
    return dicomError(error, "No se pudo borrar la medición.");
  }
}
