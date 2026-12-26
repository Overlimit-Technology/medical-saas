import { NextResponse } from "next/server";
import { recordPublicBookingConsent } from "@/server/consent/ConsentService";
import { z } from "zod";
import { BookingError, BookingService } from "@/server/booking/BookingService";
import { joinPublicWaitlist } from "@/server/booking/bookingWaitlist";
import { clientIp, isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { reportError } from "@/server/monitoring/errorMonitor";
import { afterResponse } from "@/server/http/afterResponse";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  doctorId: z.string().max(60).optional().or(z.literal("")),
  // Con «cualquier profesional»: qué atención necesita.
  area: z.string().min(1).max(80).optional(),
  fromDate: z.string().max(10),
  toDate: z.string().max(10),
  timePreference: z.enum(["any", "morning", "afternoon"]).default("any"),
  firstName: z.string().trim().min(2).max(60),
  lastName: z.string().trim().min(2).max(60),
  run: z.string().trim().min(7).max(14),
  phone: z
    .string()
    .trim()
    .regex(/^[+\d][\d\s-]{7,15}$/, "Escribe un teléfono válido."),
  email: z.string().trim().email("Escribe un correo válido.").max(120).optional().or(z.literal("")),
  consent: z.boolean().refine((value) => value === true, { message: "Debes aceptar el uso de tus datos para avisarte." }),
  communications: z.boolean().optional(),
  // Campo trampa para bots: las personas no lo ven ni lo llenan.
  website: z.string().max(0).optional(),
});

/** F-016 · «Avísame si se libera una hora» desde la reserva online pública. */
export async function POST(req: Request, props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  try {
    if (await isPublicRateLimited(req, "waitlist")) {
      return NextResponse.json({ ok: false, error: "Demasiados intentos. Espera unos minutos o llama a la clínica." }, { status: 429 });
    }
    const body = await req.json().catch(() => null);
    if (body && typeof body === "object" && "website" in body && body.website) {
      return NextResponse.json({ ok: false, error: "No se pudo completar la solicitud." }, { status: 400 });
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Faltan datos o no son válidos." }, { status: 400 });
    }
    const d = parsed.data;
    const clinic = await BookingService.resolveClinic(params.key);
    const result = await joinPublicWaitlist({
      clinic,
      doctorId: d.doctorId || null,
      area: d.area,
      fromDate: d.fromDate,
      toDate: d.toDate,
      timePreference: d.timePreference,
      patient: { firstName: d.firstName, lastName: d.lastName, run: d.run, phone: d.phone, email: d.email || undefined, communicationsConsent: d.communications === true },
    });
    // 2.6: la casilla obligatoria queda registrada (origen «reserva online»). Nunca bloquea la respuesta.
    afterResponse(() => recordPublicBookingConsent({ clinicId: clinic.clinicId, run: d.run, marketing: d.communications === true, ip: clientIp(req) }));
    return NextResponse.json({ ok: true, waitlist: result });
  } catch (error) {
    if (error instanceof BookingError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 409 });
    }
    await reportError(error, { source: "api", route: "/api/public/booking/[key]/waitlist", status: 500 });
    return NextResponse.json({ ok: false, error: "No se pudo completar la solicitud." }, { status: 500 });
  }
}
