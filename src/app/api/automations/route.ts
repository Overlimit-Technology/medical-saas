import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { AppointmentAutomationService } from "@/server/automations/AppointmentAutomationService";
import { automationFail } from "@/server/automations/http";

export const dynamic = "force-dynamic";

/** OP01 · GET /api/automations → reglas de la sede con lo que hicieron en 30 días. Solo administración. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    return NextResponse.json({ ok: true, items: await AppointmentAutomationService.list(session.clinicId) });
  } catch (error) {
    return automationFail(error, "No se pudieron cargar las automatizaciones.");
  }
}

/** OP01 · POST /api/automations {name, trigger, offsetHours, action, config} → nueva regla (encendida). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const body = await req.json().catch(() => null);
    const item = await AppointmentAutomationService.create(session.clinicId, body, session.userId);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return automationFail(error, "No se pudo crear la automatización.");
  }
}
