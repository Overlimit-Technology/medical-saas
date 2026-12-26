import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { readUnsubscribeToken } from "@/server/mass/unsubscribe";
import UnsubscribeButton from "./UnsubscribeButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Dejar de recibir correos", robots: { index: false, follow: false } };

/** Página del enlace de baja que va al pie de cada envío masivo. */
export default async function UnsubscribePage(
  props: { params: Promise<{ token: string }>; searchParams: Promise<{ r?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const token = decodeURIComponent(params.token);
  let patientId: string | null = null;
  try {
    patientId = readUnsubscribeToken(token);
  } catch {
    patientId = null;
  }
  // Un interesado (correo de una automatización) o un paciente (envío masivo).
  const patient = !patientId
    ? null
    : patientId.startsWith("lead")
      ? await prisma.crmLead.findUnique({ where: { id: patientId.slice(4) }, select: { communicationsConsent: true, clinic: { select: { name: true } } } })
      : await prisma.patient.findUnique({ where: { id: patientId }, select: { communicationsConsent: true, clinic: { select: { name: true } } } });

  return (
    <div className="min-h-screen bg-surface-2">
      <main className="mx-auto flex min-h-screen max-w-md items-center px-4">
        <div className="w-full rounded-3xl border border-line bg-surface p-7 text-center shadow-sm">
          {!patient ? (
            <p className="text-[15px] text-ink">Este enlace de baja no es válido. Si quieres dejar de recibir correos, responde el correo que te llegó.</p>
          ) : (
            <UnsubscribeButton token={token} campaignToken={typeof searchParams.r === "string" ? searchParams.r.slice(0, 64) : undefined} clinicName={patient.clinic.name} alreadyOut={patient.communicationsConsent !== true} />
          )}
        </div>
      </main>
    </div>
  );
}
