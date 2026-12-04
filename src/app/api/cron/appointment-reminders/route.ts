import { NextResponse } from "next/server";
import { assertCronAuth } from "@/server/cron/cronAuth";
import { runJob } from "@/server/cron/JobRunner";
import { sendAppointmentReminders } from "@/server/notifications/AppointmentReminders";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/appointment-reminders
 * Recordatorio por correo de las citas de mañana (hora de Chile). Lo llama Vercel Cron una vez al día
 * (`vercel.json`) con `Authorization: Bearer <CRON_SECRET>`; también acepta `x-cron-secret`.
 * Es idempotente: cada cita guarda `reminderSentAt` y nunca recibe dos recordatorios por la misma hora.
 */
export async function GET(req: Request) {
  const denied = assertCronAuth(req);
  if (denied) return denied;

  const origin = new URL(req.url).origin;
  const run = await runJob("appointment-reminders", () => sendAppointmentReminders({ origin }));
  return NextResponse.json({ ok: run.status !== "FAILED", ...run }, { status: run.status === "FAILED" ? 500 : 200 });
}
