import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { LandingPagesService } from "@/server/landing/LandingPagesService";
import { landingFail } from "@/server/landing/http";

export const dynamic = "force-dynamic";

/** F-048 · GET → la página con sus bloques y los datos de la clínica para la vista previa. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const [item, clinic] = await Promise.all([LandingPagesService.get(session, params.id), LandingPagesService.previewClinic(session.clinicId)]);
    return NextResponse.json({ ok: true, item, clinic });
  } catch (error) {
    return landingFail(error, "No se pudo cargar la página.");
  }
}

const patchSchema = z.object({
  title: z.string().max(200).optional(),
  // Los bloques se validan en detalle en cleanBlocks (con mensajes para el editor).
  blocks: z.array(z.unknown()).max(40).optional(),
  published: z.boolean().optional(),
  archived: z.boolean().optional(),
});

/** F-048 · PATCH {title?, blocks?} guarda; {published} publica o despublica; {archived} archiva o restaura. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    if (Number(req.headers.get("content-length") ?? 0) > 200_000) return NextResponse.json({ ok: false, error: "La página es demasiado grande." }, { status: 413 });
    const session = await requireClinicSession();
    const d = patchSchema.parse(await req.json().catch(() => null));
    let item = null;
    if (d.title !== undefined || d.blocks !== undefined) item = await LandingPagesService.update(session, params.id, { title: d.title, blocks: d.blocks });
    if (d.archived !== undefined) item = await LandingPagesService.setArchived(session, params.id, d.archived);
    if (d.published !== undefined) item = await LandingPagesService.setPublished(session, params.id, d.published);
    if (!item) return NextResponse.json({ ok: false, error: "Nada que guardar." }, { status: 400 });
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return landingFail(error, "No se pudo guardar la página.");
  }
}
