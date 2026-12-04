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
 * PA02: `?only=hourly` (programador cada 5 min, `.github/workflows/cron-crm.yml`) atiende solo a las sedes que
 * eligieron «N horas antes»; el «día anterior» sigue en el cron diario.
 */
export async function GET(req: Request) {
  const denied = assertCronAuth(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const origin = url.origin;
  const hourly = url.searchParams.get("only") === "hourly";
  const run = await runJob(hourly ? "appointment-reminders-hourly" : "appointment-reminders", () =>
    sendAppointmentReminders({ origin, ...(hourly ? { only: "hourly" as const } : {}) }),
  );
  return NextResponse.json({ ok: run.status !== "FAILED", ...run }, { status: run.status === "FAILED" ? 500 : 200 });
}
