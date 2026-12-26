import { NextResponse } from "next/server";
import { z } from "zod";
import { canSeeClinical } from "@/lib/navigation";
import { requireAction } from "@/server/auth/requireAction";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { actorOf, dicomError } from "@/server/imaging/dicomRoute";
import { PatientImagingService } from "@/server/imaging/PatientImagingService";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type P = { params: Promise<{ id: string; imagingId: string }> };

async function editor() {
  const session = await requireClinicSession();
  requireRole(session, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]);
  requireAction(session, "PATIENTS", "edit");
  return { ...actorOf(session), canSeeClinical: canSeeClinical(session) };
}

/** Quita la imagen de la ficha con su motivo. No se borra: queda guardada y se puede deshacer. */
export async function DELETE(req: Request, props: P) {
  const params = await props.params;
  try {
    const actor = await editor();
    const parsed = z.object({ reason: z.string().trim().min(3).max(200) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Falta decir por qué se quita." }, { status: 400 });
    await PatientImagingService.remove(actor, params.id, params.imagingId, parsed.data.reason);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return dicomError(error, "No se pudo quitar la imagen.");
  }
}

/** Deshacer: vuelve a la ficha. */
export async function PATCH(_req: Request, props: P) {
  const params = await props.params;
  try {
    await PatientImagingService.restore(await editor(), params.id, params.imagingId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return dicomError(error, "No se pudo devolver la imagen.");
  }
}
