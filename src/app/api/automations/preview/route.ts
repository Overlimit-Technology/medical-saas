import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { AppointmentAutomationService } from "@/server/automations/AppointmentAutomationService";
import { automationFail } from "@/server/automations/http";

export const dynamic = "force-dynamic";

/**
 * OP01 · POST /api/automations/preview {trigger, offsetHours, action, config} → con qué citas se habría
 * activado la regla en los últimos 7 días y un ejemplo de lo que haría. No guarda ni actúa. Solo administración.
 */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const body = await req.json().catch(() => null);
    return NextResponse.json({ ok: true, preview: await AppointmentAutomationService.preview(session.clinicId, body) });
  } catch (error) {
    return automationFail(error, "No se pudo calcular la vista previa.");
  }
}
