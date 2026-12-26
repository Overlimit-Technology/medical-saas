import type { Metadata } from "next";
import PublicBooking from "@/presentation/booking/PublicBooking";

export const metadata: Metadata = {
  title: "Reserva tu hora",
  // La pagina usa un enlace privado por sede: no debe aparecer en buscadores.
  robots: { index: false, follow: false },
};

export default async function ReservarPage(props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  return (
    <div className="min-h-screen bg-surface-2">
      <PublicBooking bookingKey={params.key} />
    </div>
  );
}
