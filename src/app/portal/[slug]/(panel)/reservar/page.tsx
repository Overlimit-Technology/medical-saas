import PortalBooking from "@/presentation/portal/PortalBooking";
import { BookingService } from "@/server/booking/BookingService";
import { requirePortalPage } from "@/server/portal/PortalService";
import { bookingReasons } from "@/server/booking/bookingReasons";
import { deadlineText } from "@/lib/portal/deadline";
import { selfServiceRules } from "@/server/appointments/SelfService";

export const dynamic = "force-dynamic";

export default async function PortalReservar(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const ctx = await requirePortalPage(params.slug);
  const doctors = await BookingService.listDoctors(ctx.clinic.clinicId);
  const [reasons, rules] = await Promise.all([bookingReasons(ctx.clinic.clinicId, doctors), selfServiceRules(ctx.clinic.clinicId)]);

  return (
    <section className="view" aria-label="Reservar hora">
      <div className="page-head">
        <div>
          <span className="tag">Reservar hora</span>
          <h1>
            Elige con quién <span className="accent">atenderte</span>
          </h1>
          <p className="lead">Primero la persona y después el día y la hora que te acomoden. La clínica confirma tu hora y te avisa por correo.</p>
        </div>
      </div>
      <PortalBooking slug={params.slug} doctors={doctors} clinicAddress={ctx.clinic.address} reasons={reasons} deadline={deadlineText(rules)} />
    </section>
  );
}
