import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { listPatientAgreements, savePatientAgreement } from "@/server/agreements/AgreementsService";
import { agreementFail, badRequest, patientAgreementSchema } from "@/server/agreements/agreementsHttp";

export const dynamic = "force-dynamic";

/** GC05 · GET: convenios del paciente y los que la sede tiene para agregar. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const data = await listPatientAgreements(session, params.id);
    return NextResponse.json({ ok: true, ...data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return agreementFail(error, "No se pudieron cargar los convenios del paciente.");
  }
}

/** GC05 · POST: agrega o actualiza un convenio del paciente con su número de afiliado. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const body = patientAgreementSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Revisa el convenio del paciente.");
    const item = await savePatientAgreement(session, params.id, body.data);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return agreementFail(error, "No se pudo guardar el convenio del paciente.");
  }
}
