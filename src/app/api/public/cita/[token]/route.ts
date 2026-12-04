import { NextResponse } from "next/server";
import { z } from "zod";
import { clientIp, isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { AppointmentActionError, actOnAppointment } from "@/server/appointments/AppointmentActions";

export const dynamic = "force-dynamic";

const schema = z.object({ appointmentId: z.string().min(1).max(64), action: z.enum(["confirm", "cancel"]) });

/** PA02 · El paciente confirma o cancela desde el enlace del recordatorio (sin sesión: el enlace firmado basta). */
export async function POST(req: Request, { params }: { params: { token: string } }) {
  if (isPublicRateLimited(req, "book")) {
    return NextResponse.json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }, { status: 429 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
  try {
    const result = await actOnAppointment(params.token, parsed.data.appointmentId, parsed.data.action, {
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof AppointmentActionError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[cita] error", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: "No se pudo guardar tu respuesta. Inténtalo de nuevo." }, { status: 500 });
  }
}
