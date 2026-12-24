import { NextResponse } from "next/server";
import { BookingError, BookingService } from "@/server/booking/BookingService";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { publicWaitlistEnabled } from "@/server/booking/bookingWaitlist";
import { reportError } from "@/server/monitoring/errorMonitor";
import { depositOptions } from "@/server/payments/DepositService";
import { clinicHoursText } from "@/server/holidays/hoursText";

export const dynamic = "force-dynamic";

/** Datos publicos de la sede para la pagina de reservas. Nunca incluye datos de pacientes ni correos. */
export async function GET(req: Request, { params }: { params: { key: string } }) {
  try {
    if (await isPublicRateLimited(req, "read")) {
      return NextResponse.json({ ok: false, error: "Demasiadas solicitudes." }, { status: 429 });
    }

    const clinic = await BookingService.resolveClinic(params.key);
    const [doctors, waitlist, deposits, hours] = await Promise.all([
      BookingService.listDoctors(clinic.clinicId),
      publicWaitlistEnabled(clinic.clinicId),
      depositOptions(clinic.clinicId).catch(() => null),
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
      // 3.2: tratamientos con abono en línea (null si la sede no cobra en línea).
      deposits: deposits && deposits.treatments.length ? deposits : null,
    });
  } catch (error) {
    if (error instanceof BookingError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 404 });
    }
    await reportError(error, { source: "api", route: "/api/public/booking/[key]/info", status: 500 });
    return NextResponse.json({ ok: false, error: "No se pudo cargar la reserva." }, { status: 500 });
  }
}
