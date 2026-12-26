import type { Metadata } from "next";
import { AppointmentActionError, EXPIRED_LINK, loadActionPage } from "@/server/appointments/AppointmentActions";
import AppointmentActionsPanel from "./AppointmentActionsPanel";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Tu cita", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** PA02 · Página del enlace del recordatorio: confirmar o cancelar las citas de ese día. */
export default async function AppointmentActionPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const token = decodeURIComponent(params.token);
  let data: Awaited<ReturnType<typeof loadActionPage>> | null = null;
  let error: string | null = null;
  try {
    data = await loadActionPage(token);
  } catch (e) {
    error = e instanceof AppointmentActionError ? e.message : EXPIRED_LINK;
  }

  return (
    <div className="min-h-screen bg-surface-2">
      <main className="mx-auto flex min-h-screen max-w-md items-center px-4 py-10">
        <div className="w-full rounded-3xl border border-line bg-surface p-7 shadow-sm">
          {!data ? (
            <p className="text-center text-[15px] text-ink">{error}</p>
          ) : (
            <AppointmentActionsPanel token={token} clinic={data.clinic} patientFirstName={data.patientFirstName} initial={data.appointments} />
          )}
        </div>
      </main>
    </div>
  );
}
