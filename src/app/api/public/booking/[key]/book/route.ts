import { NextResponse } from "next/server";
import { recordPublicBookingConsent } from "@/server/consent/ConsentService";
import { z } from "zod";
import { BookingError, BookingService } from "@/server/booking/BookingService";
import { clientIp, isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { notifyOnlineBooking } from "@/server/booking/notifyOnlineBooking";
import { reportError } from "@/server/monitoring/errorMonitor";
import { startDeposit } from "@/server/payments/DepositService";
import { afterResponse } from "@/server/http/afterResponse";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  doctorId: z.string().min(1).max(60),
  // Con «cualquier profesional»: qué atención necesita.
  area: z.string().min(1).max(80).optional(),
  startAt: z.string().min(10).max(40),
  firstName: z.string().trim().min(2).max(60),
  lastName: z.string().trim().min(2).max(60),
  run: z.string().trim().min(7).max(14),
  phone: z
    .string()
    .trim()
    .regex(/^[+\d][\d\s-]{7,15}$/, "Escribe un teléfono válido."),
  email: z.string().trim().email("Escribe un correo válido.").max(120).optional().or(z.literal("")),
  consent: z.boolean().refine((value) => value === true, {
    message: "Debes aceptar el uso de tus datos para reservar.",
  }),
  // Sesión 9: consentimiento opcional para recordatorios y novedades (solo se guarda en pacientes nuevos).
  communications: z.boolean().optional(),
  // PA01/FI01: campaña y canal de origen (parámetros del enlace).
  origin: z
    .object({
      campaign: z.string().trim().max(120).optional(),
      utmSource: z.string().trim().max(120).optional(),
      utmMedium: z.string().trim().max(120).optional(),
      utmCampaign: z.string().trim().max(120).optional(),
    })
    .optional(),
  // A qué viene (opcional): queda en la cita. Si pide abono y la sede tiene pagos en línea, se abre el cobro.
  treatmentId: z.string().min(1).max(60).optional(),
  // Campo trampa para bots: las personas no lo ven ni lo llenan.
  website: z.string().max(0).optional(),
});

export async function POST(req: Request, props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  try {
    if (await isPublicRateLimited(req, "book")) {
      return NextResponse.json(
        { ok: false, error: "Demasiados intentos. Espera unos minutos o llama a la clínica." },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    // Un bot que llena el campo trampa recibe un error generico, sin pistas.
    if (body && typeof body === "object" && "website" in body && body.website) {
      return NextResponse.json({ ok: false, error: "No se pudo completar la reserva." }, { status: 400 });
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message ?? "Faltan datos o no son válidos." },
        { status: 400 }
      );
    }

    const clinic = await BookingService.resolveClinic(params.key);
    const booking = await BookingService.book({
      clinic,
      doctorId: parsed.data.doctorId,
      area: parsed.data.area,
      treatmentId: parsed.data.treatmentId,
      startAt: parsed.data.startAt,
      patient: {
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        run: parsed.data.run,
        phone: parsed.data.phone,
        email: parsed.data.email || undefined,
        communicationsConsent: parsed.data.communications === true,
      },
      origin: parsed.data.origin,
    });

    // 2.6: la casilla obligatoria queda registrada con versión, fecha y origen «reserva online». Nunca bloquea la respuesta.
    afterResponse(() => recordPublicBookingConsent({ clinicId: clinic.clinicId, run: parsed.data.run, marketing: parsed.data.communications === true, ip: clientIp(req) }));

    // 3.2: abono en línea. Si falla el proveedor, la reserva sigue y se paga en recepción.
    const deposit = parsed.data.treatmentId
      ? await startDeposit({ clinicId: clinic.clinicId, appointmentId: booking.appointmentId, treatmentId: parsed.data.treatmentId, returnPath: `/reservar/${params.key}` }).catch((error) => {
          console.error("[abono] reserva", error instanceof Error ? error.message : error);
          return null;
        })
      : null;

    // Aviso a recepcion y correo al paciente: nunca bloquean la respuesta.
    afterResponse(() => notifyOnlineBooking({
      clinicId: clinic.clinicId,
      clinicName: clinic.name,
      appointmentId: booking.appointmentId,
      doctorId: booking.doctorId,
      doctorName: booking.doctorName,
      patientName: `${parsed.data.firstName} ${parsed.data.lastName}`,
      patientEmail: parsed.data.email || null,
      when: booking.when,
      origin: new URL(req.url).origin,
    }));

    return NextResponse.json({
      ok: true,
      booking: {
        when: booking.when,
        time: booking.time,
        doctorName: booking.doctorName,
        clinicName: booking.clinicName,
        deposit,
      },
    });
  } catch (error) {
    if (error instanceof BookingError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 409 });
    }
    console.error("[booking] error inesperado al reservar:", error);
    await reportError(error, { source: "api", route: "/api/public/booking/[key]/book", status: 500 });
    return NextResponse.json({ ok: false, error: "No se pudo completar la reserva." }, { status: 500 });
  }
}
