import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { removePatientAgreement } from "@/server/agreements/AgreementsService";
import { agreementFail } from "@/server/agreements/agreementsHttp";

export const dynamic = "force-dynamic";

/** GC05 · DELETE: quita el convenio del paciente (queda desactivado; los cobros pasados no cambian). */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string; paId: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    await removePatientAgreement(session, params.id, params.paId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return agreementFail(error, "No se pudo quitar el convenio.");
  }
}
