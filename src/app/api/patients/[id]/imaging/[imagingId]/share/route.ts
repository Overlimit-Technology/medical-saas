import { NextResponse } from "next/server";
import { z } from "zod";
import { canSeeClinical } from "@/lib/navigation";
import { actorOf, dicomError, dicomReader } from "@/server/imaging/dicomRoute";
import { PatientImagingService } from "@/server/imaging/PatientImagingService";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** «El paciente lo ve en su portal»: por defecto, no. */
export async function POST(
  req: Request,
  props: { params: Promise<{ id: string; imagingId: string }> }
) {
  const params = await props.params;
  try {
    const session = await dicomReader();
    const parsed = z.object({ shared: z.boolean() }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Falta indicar si se muestra." }, { status: 400 });
    const r = await PatientImagingService.share({ ...actorOf(session), canSeeClinical: canSeeClinical(session) }, params.id, params.imagingId, parsed.data.shared);
    return NextResponse.json({ ok: true, ...r });
  } catch (error) {
    return dicomError(error, "No se pudo cambiar lo que ve el paciente.");
  }
}
