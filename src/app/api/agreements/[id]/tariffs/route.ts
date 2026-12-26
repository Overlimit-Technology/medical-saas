import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { addTariff } from "@/server/agreements/AgreementsService";
import { agreementFail, badRequest, tariffSchema } from "@/server/agreements/agreementsHttp";

export const dynamic = "force-dynamic";

/** GC05 · POST: agrega una tarifa al convenio (rechaza vigencias que se cruzan con otra de la misma prestación). */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const body = tariffSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Revisa la tarifa.");
    const item = await addTariff(session, params.id, body.data);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return agreementFail(error, "No se pudo guardar la tarifa.");
  }
}
