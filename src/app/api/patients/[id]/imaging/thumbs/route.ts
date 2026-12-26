import { NextResponse } from "next/server";
import { requireCareAccess } from "@/server/clinical/CareAccess";
import { ImagingReadingService, THUMBS_PER_REQUEST } from "@/server/imaging/ImagingReadingService";
import { dicomError, dicomReader } from "@/server/imaging/dicomRoute";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Miniaturas de una pantalla de la galería (`?ids=a,b,c`): el mismo permiso que abrir la imagen. */
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await dicomReader();
    await requireCareAccess(session, params.id);
    const ids = (new URL(req.url).searchParams.get("ids") ?? "").split(",").map((x) => x.trim()).filter((x) => /^[A-Za-z0-9_-]{1,40}$/.test(x)).slice(0, THUMBS_PER_REQUEST);
    const items = ids.length ? await ImagingReadingService.thumbs(session.clinicId, params.id, ids) : {};
    return NextResponse.json({ ok: true, items }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return dicomError(error, "No se pudieron cargar las miniaturas.");
  }
}
