import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { noticesEnabled, runDueJobs } from "@/server/cron/frequentJobs";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/avisos/al-dia: mientras alguien del equipo tiene la app abierta, los avisos que ya tocan salen a su hora.
 * No recibe ni devuelve datos: qué se revisa y cada cuánto lo decide el servidor.
 */
export async function POST() {
  try {
    await requireClinicSession();
    if (noticesEnabled()) await runDueJobs();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, "No se pudieron revisar los avisos.");
  }
}
