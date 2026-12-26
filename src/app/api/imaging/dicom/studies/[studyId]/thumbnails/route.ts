import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { ImagingReadingService } from "@/server/imaging/ImagingReadingService";
import { actorOf, dicomError } from "@/server/imaging/dicomRoute";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  items: z.array(z.object({ seriesId: z.string().max(40).optional(), seriesUid: z.string().max(64).optional(), image: z.string().max(100_000) })).min(1).max(40),
});

/** Guarda la miniatura de cada serie: la dibuja el navegador al importar o la primera vez que se abre el estudio. */
export async function POST(req: Request, props: { params: Promise<{ studyId: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]);
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Miniaturas inválidas." }, { status: 400 });
    return NextResponse.json({ ok: true, ...(await ImagingReadingService.saveSeriesThumbs(actorOf(session), params.studyId, parsed.data.items)) });
  } catch (error) {
    return dicomError(error, "No se pudieron guardar las miniaturas.");
  }
}
