import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { updateAgreement } from "@/server/agreements/AgreementsService";
import { agreementFail, agreementSchema, badRequest } from "@/server/agreements/agreementsHttp";

export const dynamic = "force-dynamic";

/** GC05 · PATCH: edita, desactiva o reactiva un convenio (Administración). */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const body = agreementSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Revisa los datos del convenio.");
    const item = await updateAgreement(session, params.id, body.data);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return agreementFail(error, "No se pudo guardar el convenio.");
  }
}
