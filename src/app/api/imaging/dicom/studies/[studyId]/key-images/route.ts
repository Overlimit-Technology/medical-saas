import { NextResponse } from "next/server";
import { z } from "zod";
import { DicomReviewService } from "@/server/imaging/DicomReviewService";
import { actorOf, dicomError, dicomReader } from "@/server/imaging/dicomRoute";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type P = { params: Promise<{ studyId: string }> };

/** PA18 · Imágenes clave del estudio. */
export async function GET(_req: Request, props: P) {
  const params = await props.params;
  try {
    const session = await dicomReader();
    return NextResponse.json({ ok: true, items: await DicomReviewService.keyImages(actorOf(session), params.studyId) });
  } catch (error) {
    return dicomError(error, "No se pudieron cargar las imágenes clave.");
  }
}

/** Marca o desmarca la imagen como clave. */
export async function POST(req: Request, props: P) {
  const params = await props.params;
  try {
    const session = await dicomReader();
    const parsed = z
      .object({ seriesId: z.string().min(1).max(40), instanceId: z.string().min(1).max(40), frame: z.number().int().min(0).max(9999).default(0), note: z.string().max(300).nullable().optional() })
      .safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Imagen inválida." }, { status: 400 });
    return NextResponse.json({ ok: true, ...(await DicomReviewService.toggleKeyImage(actorOf(session), params.studyId, parsed.data)) });
  } catch (error) {
    return dicomError(error, "No se pudo marcar la imagen.");
  }
}
