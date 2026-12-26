import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { updateReceivable } from "@/server/agreements/AgreementsService";
import { agreementFail, badRequest, receivableActionSchema } from "@/server/agreements/agreementsHttp";

export const dynamic = "force-dynamic";

/** GC05 · PATCH: marca la cuenta como facturada (N.º de factura), pagada o la vuelve a «por facturar». Administración. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const body = receivableActionSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Revisa los datos.");
    const item = await updateReceivable(session, params.id, body.data);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return agreementFail(error, "No se pudo actualizar la cuenta.");
  }
}
