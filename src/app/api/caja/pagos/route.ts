import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { PagosService } from "@/server/caja/PagosService";
import { legacyCashGone } from "@/server/caja/legacyCash";

/** GET /api/caja/pagos?patientId= -> historial de pagos antiguos del paciente (solo lectura). */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "CAJA");

    const { searchParams } = new URL(req.url);
    const patientId = searchParams.get("patientId");
    if (!patientId) {
      return NextResponse.json({ ok: false, error: "El paciente es obligatorio." }, { status: 400 });
    }

    const data = await PagosService.listPaymentHistory(session.clinicId, patientId);
    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    return apiError(error, "No se pudo cargar el historial de pagos.");
  }
}

/** POST /api/caja/pagos (pago de la caja diaria antigua) -> 410. Desde 1.4 los cobros se hacen en la caja por turno. */
export async function POST() {
  try {
    const session = await requireClinicSession();
    requireAction(session, "CAJA", "create");
    requireRole(session, ["ADMIN"], "CAJA");
    return legacyCashGone();
  } catch (error) {
    return apiError(error, "No se pudo registrar el historial de pago.");
  }
}
