import { NextResponse } from "next/server";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { AppointmentActionError, slotsFromLink } from "@/server/appointments/AppointmentActions";
import { reportError } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";

/** PA15 · GET /api/public/cita/[token]/horas?appointmentId=&from=YYYY-MM-DD&doctorId= → horas libres para mover la cita. */
export async function GET(req: Request, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  if (await isPublicRateLimited(req, "read")) return NextResponse.json({ ok: false, error: "Demasiadas consultas. Espera un momento." }, { status: 429 });
  const url = new URL(req.url);
  const appointmentId = url.searchParams.get("appointmentId") ?? "";
  const from = url.searchParams.get("from") ?? undefined;
  const doctorId = url.searchParams.get("doctorId");
  if (!appointmentId || appointmentId.length > 64 || (from && !/^\d{4}-\d{2}-\d{2}$/.test(from))) {
    return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
  }
  try {
    return NextResponse.json({ ok: true, ...(await slotsFromLink(params.token, appointmentId, { fromDate: from, doctorId })) });
  } catch (error) {
    if (error instanceof AppointmentActionError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[cita/horas] error", error instanceof Error ? error.message : error);
    await reportError(error, { source: "api", route: "/api/public/cita/[token]/horas", status: 500 });
    return NextResponse.json({ ok: false, error: "No se pudieron cargar las horas." }, { status: 500 });
  }
}
