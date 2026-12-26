import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { AppointmentAutomationService } from "@/server/automations/AppointmentAutomationService";
import { automationFail } from "@/server/automations/http";

export const dynamic = "force-dynamic";

/** OP01 · PATCH /api/automations/[id] {enabled?, name?, trigger?, offsetHours?, action?, config?}. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const item = await AppointmentAutomationService.update(session.clinicId, params.id, body, session.userId);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return automationFail(error, "No se pudo guardar la automatización.");
  }
}

/** OP01 · DELETE /api/automations/[id] → borra la regla y su registro (las tareas creadas se quedan). */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    await AppointmentAutomationService.remove(session.clinicId, params.id, session.userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return automationFail(error, "No se pudo borrar la automatización.");
  }
}
