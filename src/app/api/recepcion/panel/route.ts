import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { receptionPanel } from "@/server/recepcion/RecepcionService";

export const dynamic = "force-dynamic";

/** GET /api/recepcion/panel -> citas de hoy con su etapa (agenda, sala de espera e indicadores). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, data: await receptionPanel(session) });
  } catch (error) {
    return apiError(error, "No se pudo cargar el panel.");
  }
}
