import { requireClinicSession } from "@/server/auth/requireSession";
import { activeConsent } from "@/server/consent/ConsentService";
import { MANDATORY_CONSENT_LABEL } from "@/lib/consent/consent";

export const dynamic = "force-dynamic";

/** 2.6 · Texto vigente del consentimiento, para leerlo al paciente en recepción. */
export default async function ConsentimientoInterno() {
  const session = await requireClinicSession();
  const consent = await activeConsent(session.clinicId);
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
      <header>
        <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">Consentimiento · versión {consent.version || "Zensya"}</p>
        <h1 className="font-display text-[24px] font-bold text-slate-900">Términos y consentimiento informado</h1>
        <p className="mt-1 text-[13.5px] text-slate-600">
          Lo que acepta el paciente al marcar «{MANDATORY_CONSENT_LABEL}». La publicidad es aparte y opcional.
        </p>
      </header>
      {consent.sections.map((s) => (
        <section key={s.key} className="zs-glass rounded-[20px] p-5">
          <h2 className="font-display text-[16px] font-bold text-slate-900">{s.title}</h2>
          <p className="mt-1 whitespace-pre-line text-[14px] leading-relaxed text-slate-700">{s.body}</p>
        </section>
      ))}
    </main>
  );
}
