import { NextResponse } from "next/server";
import { recordPublicBookingConsent } from "@/server/consent/ConsentService";
import { z } from "zod";
import { BookingError, BookingService } from "@/server/booking/BookingService";
import { clientIp, isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { notifyOnlineBooking } from "@/server/booking/notifyOnlineBooking";
import { joinPublicGroupSession, listPublicGroupSessions } from "@/server/booking/bookingGroups";
import { reportError } from "@/server/monitoring/errorMonitor";
import { afterResponse } from "@/server/http/afterResponse";

export const dynamic = "force-dynamic";

/** F-017 · GET: sesiones grupales con cupos que la sede ofrece en línea (sin datos de inscritos). */
export async function GET(req: Request, props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  try {
    if (await isPublicRateLimited(req, "read")) return NextResponse.json({ ok: false, error: "Demasiadas solicitudes." }, { status: 429 });
    const clinic = await BookingService.resolveClinic(params.key);
    return NextResponse.json({ ok: true, sessions: await listPublicGroupSessions(clinic.clinicId) });
  } catch (error) {
    if (error instanceof BookingError) return NextResponse.json({ ok: false, error: error.message }, { status: 404 });
    await reportError(error, { source: "api", route: "/api/public/booking/[key]/grupos", status: 500 });
    return NextResponse.json({ ok: false, error: "No se pudieron cargar las sesiones." }, { status: 500 });
  }
}

const bodySchema = z.object({
  sessionId: z.string().min(1).max(64),
  firstName: z.string().trim().min(2).max(60),
  lastName: z.string().trim().min(2).max(60),
  run: z.string().trim().min(7).max(14),
  phone: z
    .string()
    .trim()
    .regex(/^[+\d][\d\s-]{7,15}$/, "Escribe un teléfono válido."),
  email: z.string().trim().email("Escribe un correo válido.").max(120).optional().or(z.literal("")),
  consent: z.boolean().refine((value) => value === true, { message: "Debes aceptar el uso de tus datos para reservar." }),
  communications: z.boolean().optional(),
  website: z.string().max(0).optional(),
});

/** F-017 · POST: toma un cupo de una sesión grupal con los datos del paciente (mismo límite que reservar). */
export async function POST(req: Request, props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  try {
    if (await isPublicRateLimited(req, "book")) return NextResponse.json({ ok: false, error: "Demasiados intentos. Espera unos minutos o llama a la clínica." }, { status: 429 });
    const body = await req.json().catch(() => null);
    if (body && typeof body === "object" && "website" in body && body.website) return NextResponse.json({ ok: false, error: "No se pudo completar la reserva." }, { status: 400 });
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Faltan datos o no son válidos." }, { status: 400 });
    const d = parsed.data;
    const clinic = await BookingService.resolveClinic(params.key);
    const booking = await joinPublicGroupSession({
      clinic,
      sessionId: d.sessionId,
      patient: { firstName: d.firstName, lastName: d.lastName, run: d.run, phone: d.phone, email: d.email || undefined, communicationsConsent: d.communications === true },
    });
    afterResponse(() => notifyOnlineBooking({
      clinicId: clinic.clinicId,
      clinicName: clinic.name,
      appointmentId: booking.appointmentId,
      doctorId: booking.doctorId,
      doctorName: booking.doctorName,
      patientName: `${d.firstName} ${d.lastName}`,
      patientEmail: d.email || null,
      when: booking.when,
      origin: new URL(req.url).origin,
      groupTitle: booking.title,
    }));
    // 2.6: la casilla obligatoria queda registrada (origen «reserva online»). Nunca bloquea la respuesta.
    afterResponse(() => recordPublicBookingConsent({ clinicId: clinic.clinicId, run: d.run, marketing: d.communications === true, ip: clientIp(req) }));
    return NextResponse.json({ ok: true, booking: { title: booking.title, when: booking.when, time: booking.time, doctorName: booking.doctorName, clinicName: booking.clinicName } });
  } catch (error) {
    if (error instanceof BookingError) return NextResponse.json({ ok: false, error: error.message }, { status: 409 });
    console.error("[booking] error inesperado al tomar un cupo grupal:", error);
    await reportError(error, { source: "api", route: "/api/public/booking/[key]/grupos", status: 500 });
    return NextResponse.json({ ok: false, error: "No se pudo completar la reserva." }, { status: 500 });
  }
}
