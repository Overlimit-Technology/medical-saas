import { NextResponse } from "next/server";
import { z } from "zod";
import { PrescriptionsService } from "@/server/prescriptions/PrescriptionsService";
import { logRxAccess, rxFail, rxSession } from "@/server/prescriptions/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** F-006 · GET: recetas del paciente (con ?setup=1, además lo que necesita el armador). */
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await rxSession({ patientId: params.id });
    const setup = new URL(req.url).searchParams.get("setup") ? await PrescriptionsService.setup(session, params.id) : null;
    const items = await PrescriptionsService.list(session, params.id);
    await logRxAccess(session, params.id, "VIEW", null, req);
    return NextResponse.json({ ok: true, items, setup }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return rxFail(error, "No se pudieron cargar las recetas.");
  }
}

const schema = z.object({
  appointmentId: z.string().max(60).nullish(),
  items: z.array(z.record(z.string(), z.unknown())).max(40),
  notes: z.string().max(4000).nullish(),
  acknowledgeAllergies: z.boolean().optional(),
  publish: z.boolean().optional(),
  allergies: z.string().max(1000).nullish(),
});

/** F-006 · POST: emite la receta y su PDF. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await rxSession({ patientId: params.id });
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Revisa la receta." }, { status: 400 });
    const rx = await PrescriptionsService.create(session, { ...body.data, patientId: params.id });
    await logRxAccess(session, params.id, "EDIT", rx.id, req);
    return NextResponse.json({ ok: true, prescription: rx }, { status: 201 });
  } catch (error) {
    return rxFail(error, "No se pudo emitir la receta.");
  }
}
