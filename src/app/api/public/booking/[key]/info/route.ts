import { NextResponse } from "next/server";
import { BookingError, BookingService } from "@/server/booking/BookingService";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { publicWaitlistEnabled } from "@/server/booking/bookingWaitlist";
import { reportError } from "@/server/monitoring/errorMonitor";
import { bookingReasons } from "@/server/booking/bookingReasons";
import { aiConnected } from "@/server/ai";
import { clinicHoursText } from "@/server/holidays/hoursText";

export const dynamic = "force-dynamic";

/** Datos publicos de la sede para la pagina de reservas. Nunca incluye datos de pacientes ni correos. */
export async function GET(req: Request, props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  try {
    if (await isPublicRateLimited(req, "read")) {
      return NextResponse.json({ ok: false, error: "Demasiadas solicitudes." }, { status: 429 });
    }

    const clinic = await BookingService.resolveClinic(params.key);
    const doctors = await BookingService.listDoctors(clinic.clinicId);
    const [waitlist, reasons, hours] = await Promise.all([
      publicWaitlistEnabled(clinic.clinicId),
      bookingReasons(clinic.clinicId, doctors),
      clinicHoursText(clinic.clinicId),
    ]);

    return NextResponse.json({
      ok: true,
      clinic: {
        name: clinic.name,
        address: clinic.address,
        phone: clinic.phone,
        hours,
        slotMinutes: clinic.slotMinutes,
      },
      doctors,
      // F-016: muestra «Avísame si se libera una hora» si el plan incluye la lista de espera.
      waitlist,
      // «¿A qué vienes?», con el abono en línea de los que lo piden.
      reasons,
      // Sin un asistente conectado no se ofrece escribirle.
      assistant: aiConnected(),
    });
  } catch (error) {
    if (error instanceof BookingError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 404 });
    }
    await reportError(error, { source: "api", route: "/api/public/booking/[key]/info", status: 500 });
    return NextResponse.json({ ok: false, error: "No pudimos cargar la reserva." }, { status: 500 });
  }
}
