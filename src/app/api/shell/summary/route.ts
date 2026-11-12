import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { getShellSummary } from "@/server/shell/ShellService";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";

/** GET /api/shell/summary -> contadores y widget de la barra lateral (sede activa). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    const data = await getShellSummary(session);
    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    return apiError(error, "No se pudo cargar el resumen.");
  }
}
