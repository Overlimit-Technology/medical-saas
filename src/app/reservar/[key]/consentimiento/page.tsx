import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BookingService } from "@/server/booking/BookingService";
import { activeConsent } from "@/server/consent/ConsentService";
import { MANDATORY_CONSENT_LABEL } from "@/lib/consent/consent";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Términos y consentimiento informado", robots: { index: false, follow: false } };

/** 2.6 · Texto del consentimiento de la sede, con una sección por finalidad. */
export default async function ConsentimientoPage(props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  const clinic = await BookingService.resolveClinic(params.key).catch(() => null);
  if (!clinic) notFound();
  const consent = await activeConsent(clinic.clinicId);
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-4 bg-surface-2 px-4 py-8">
      <header className="rounded-3xl bg-accent p-6 text-on-accent">
        <p className="text-[13px] font-medium opacity-80">{consent.clinicName}</p>
        <h1 className="font-display text-[24px] font-bold">Términos y consentimiento informado</h1>
        <p className="mt-1 text-[13px] opacity-90">
          Versión {consent.version || "1"}
          {consent.createdAt ? ` · vigente desde el ${consent.createdAt.toLocaleDateString("es-CL", { day: "numeric", month: "long", year: "numeric" })}` : ""}
        </p>
      </header>
      <section className="rounded-3xl bg-surface p-6 text-[14px] leading-relaxed text-ink-2">
        <p>
          Al marcar «{MANDATORY_CONSENT_LABEL}» aceptas lo que se describe en cada sección. La publicidad es aparte y opcional: solo te la enviamos si la
          marcas. Puedes cambiar tus avisos cuando quieras desde el portal del paciente, en «Mis avisos».
        </p>
        {consent.sections.map((s) => (
          <div key={s.key} className="mt-5">
            <h2 className="font-display text-[16px] font-bold text-ink">{s.title}</h2>
            <p className="mt-1 whitespace-pre-line">{s.body}</p>
          </div>
        ))}
      </section>
    </main>
  );
}
