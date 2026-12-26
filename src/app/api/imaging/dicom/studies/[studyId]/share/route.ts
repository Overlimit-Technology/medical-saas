import { NextResponse } from "next/server";
import { z } from "zod";
import { canSeeClinical } from "@/lib/navigation";
import { DicomReviewService } from "@/server/imaging/DicomReviewService";
import { actorOf, dicomError, dicomReader } from "@/server/imaging/dicomRoute";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type P = { params: Promise<{ studyId: string }> };

/** PA18 · Estado de «Compartir con el paciente» (quién y cuándo). */
export async function GET(_req: Request, props: P) {
  const params = await props.params;
  try {
    const session = await dicomReader();
    return NextResponse.json({ ok: true, ...(await DicomReviewService.shareState(actorOf(session), params.studyId)) });
  } catch (error) {
    return dicomError(error, "No se pudo leer si el estudio está compartido.");
  }
}

/** Comparte o deja de compartir el estudio en el portal del paciente. Por defecto no se comparte. */
export async function POST(req: Request, props: P) {
  const params = await props.params;
  try {
    const session = await dicomReader();
    const parsed = z.object({ shared: z.boolean() }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Falta indicar si se comparte." }, { status: 400 });
    return NextResponse.json({ ok: true, ...(await DicomReviewService.share({ ...actorOf(session), canSeeClinical: canSeeClinical(session) }, params.studyId, parsed.data.shared)) });
  } catch (error) {
    return dicomError(error, "No se pudo cambiar si el estudio está compartido.");
  }
}
