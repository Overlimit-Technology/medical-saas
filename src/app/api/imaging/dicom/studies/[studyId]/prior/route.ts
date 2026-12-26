import { NextResponse } from "next/server";
import { DicomReviewService } from "@/server/imaging/DicomReviewService";
import { actorOf, dicomError, dicomReader } from "@/server/imaging/dicomRoute";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PA18 · Estudios anteriores del mismo paciente con alguna modalidad en común, para comparar. */
export async function GET(_req: Request, props: { params: Promise<{ studyId: string }> }) {
  const params = await props.params;
  try {
    const session = await dicomReader();
    return NextResponse.json({ ok: true, items: await DicomReviewService.priorStudies(actorOf(session), params.studyId) });
  } catch (error) {
    return dicomError(error, "No se pudieron cargar los estudios anteriores.");
  }
}
