import { NextResponse } from "next/server";
import { z } from "zod";
import { ImagingReadingService, READING_MAX } from "@/server/imaging/ImagingReadingService";
import { actorOf, dicomError, dicomReader } from "@/server/imaging/dicomRoute";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type P = { params: Promise<{ id: string; imagingId: string }> };

/** Lecturas de una imagen de la ficha, con quién las escribió y cuándo. */
export async function GET(_req: Request, props: P) {
  const params = await props.params;
  try {
    const actor = actorOf(await dicomReader());
    const items = await ImagingReadingService.list(actor, params.imagingId, params.id);
    return NextResponse.json({ ok: true, items, canWrite: await ImagingReadingService.canWrite(actor) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return dicomError(error, "No se pudo cargar la lectura.");
  }
}

/** Guarda la lectura. Si ya había una, queda la anterior guardada y esta pasa a ser la vigente. */
export async function POST(req: Request, props: P) {
  const params = await props.params;
  try {
    const actor = actorOf(await dicomReader());
    const parsed = z.object({ text: z.string().max(READING_MAX + 200) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "La lectura es demasiado larga." }, { status: 400 });
    return NextResponse.json({ ok: true, item: await ImagingReadingService.add(actor, params.imagingId, parsed.data.text, params.id) }, { status: 201 });
  } catch (error) {
    return dicomError(error, "No se pudo guardar la lectura.");
  }
}
