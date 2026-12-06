import { NextResponse } from "next/server";
import { canUseCaja } from "@/lib/navigation";
import { requireClinicSession } from "@/server/auth/requireSession";
import { checkoutAgreements } from "@/server/agreements/AgreementsService";
import { agreementFail } from "@/server/agreements/agreementsHttp";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** GC05 · GET /api/caja/convenios?patientId= -> convenios vigentes del paciente con sus tarifas de hoy (para cobrar). */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    if (!canUseCaja(session)) throw new Error("Acceso denegado.");
    const patientId = new URL(req.url).searchParams.get("patientId") ?? "";
    if (!patientId || !(await prisma.patient.findFirst({ where: { id: patientId, clinicId: session.clinicId }, select: { id: true } })))
      return NextResponse.json({ ok: true, data: { items: [] } });
    const items = await checkoutAgreements(session.clinicId, patientId);
    return NextResponse.json({ ok: true, data: { items } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return agreementFail(error, "No se pudieron cargar los convenios del paciente.");
  }
}
