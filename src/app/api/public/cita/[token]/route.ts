import { NextResponse } from "next/server";
import { z } from "zod";
import { clientIp, isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { AppointmentActionError, actOnAppointment, rescheduleFromLink } from "@/server/appointments/AppointmentActions";
import { reportError } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";

const schema = z.discriminatedUnion("action", [
  z.object({ appointmentId: z.string().min(1).max(64), action: z.literal("confirm") }),
  z.object({ appointmentId: z.string().min(1).max(64), action: z.literal("cancel") }),
  // PA15: cambiar a otra hora libre.
  z.object({ appointmentId: z.string().min(1).max(64), action: z.literal("reschedule"), newStartAt: z.string().datetime(), doctorId: z.string().min(1).max(64).nullish() }),
]);

/** PA02/PA15 · El paciente confirma, cancela o cambia la hora desde el enlace del recordatorio (sin sesión). */
export async function POST(req: Request, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  if (await isPublicRateLimited(req, "selfService")) {
    return NextResponse.json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }, { status: 429 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
  const meta = { ip: clientIp(req), userAgent: req.headers.get("user-agent"), origin: new URL(req.url).origin };
  try {
    const input = parsed.data;
    const result =
      input.action === "reschedule"
        ? await rescheduleFromLink(params.token, input.appointmentId, { newStartAt: input.newStartAt, doctorId: input.doctorId ?? null }, meta)
        : await actOnAppointment(params.token, input.appointmentId, input.action, meta);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof AppointmentActionError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[cita] error", error instanceof Error ? error.message : error);
    await reportError(error, { source: "api", route: "/api/public/cita/[token]", status: 500 });
    return NextResponse.json({ ok: false, error: "No se pudo guardar tu respuesta. Inténtalo de nuevo." }, { status: 500 });
  }
}
