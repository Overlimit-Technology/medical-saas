import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { removeTariff, updateTariff } from "@/server/agreements/AgreementsService";
import { agreementFail, badRequest, tariffSchema } from "@/server/agreements/agreementsHttp";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string; tariffId: string }> };

/** GC05 · PATCH: edita una tarifa (las ventas pasadas no cambian: guardan su copia). */
export async function PATCH(req: Request, props: Ctx) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const body = tariffSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Revisa la tarifa.");
    const item = await updateTariff(session, params.id, params.tariffId, body.data);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return agreementFail(error, "No se pudo guardar la tarifa.");
  }
}

/** GC05 · DELETE: quita la tarifa (queda desactivada, no se borra). */
export async function DELETE(_req: Request, props: Ctx) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    await removeTariff(session, params.id, params.tariffId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return agreementFail(error, "No se pudo quitar la tarifa.");
  }
}
