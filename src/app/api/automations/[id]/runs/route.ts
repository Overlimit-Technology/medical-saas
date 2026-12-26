import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { AppointmentAutomationService } from "@/server/automations/AppointmentAutomationService";
import { automationFail } from "@/server/automations/http";

export const dynamic = "force-dynamic";

/** OP01 · GET /api/automations/[id]/runs → últimas 50 ejecuciones (panel lateral). */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    return NextResponse.json({ ok: true, items: await AppointmentAutomationService.runs(session.clinicId, params.id) });
  } catch (error) {
    return automationFail(error, "No se pudo cargar el registro.");
  }
}
