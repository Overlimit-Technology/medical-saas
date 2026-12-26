"use client";

import { MANDATORY_CONSENT_LABEL, marketingConsentLabel } from "@/lib/consent/consent";
import { isValidRun } from "@/lib/run";
import { inputClass, labelClass } from "./shared";

export const emptyPatient = { firstName: "", lastName: "", run: "", phone: "", email: "", consent: false, website: "", communications: false };
export type PatientForm = typeof emptyPatient;

/** Lo que falta antes de enviar, en una frase. */
export function missing(form: PatientForm, purpose: "reservar" | "avisarte"): string | null {
  if (form.firstName.trim().length < 2 || form.lastName.trim().length < 2) return "Escribe tu nombre y tu apellido.";
  if (!isValidRun(form.run)) return "El RUN no es válido. Revisa el número y el dígito verificador.";
  if (form.phone.replace(/\D/g, "").length < 8) return "Escribe tu teléfono, para poder contactarte.";
  if (!form.consent) return `Marca la casilla para aceptar el uso de tus datos y poder ${purpose === "reservar" ? "reservar" : "avisarte"}.`;
  return null;
}

/** Los datos de la persona. 2.6: una casilla obligatoria (con el texto a mano) y la publicidad aparte, desmarcada. */
export default function PatientFields({ form, onChange, clinicName, emailHint = "para enviarte la confirmación", onReadConsent }: { form: PatientForm; onChange: (form: PatientForm) => void; clinicName: string; emailHint?: string; onReadConsent: () => void }) {
  const set = (patch: Partial<PatientForm>) => onChange({ ...form, ...patch });
  return (
    <>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label htmlFor="bk-first" className={labelClass}>
          Nombre
          <input id="bk-first" autoComplete="given-name" value={form.firstName} onChange={(e) => set({ firstName: e.target.value })} className={inputClass} />
        </label>
        <label htmlFor="bk-last" className={labelClass}>
          Apellido
          <input id="bk-last" autoComplete="family-name" value={form.lastName} onChange={(e) => set({ lastName: e.target.value })} className={inputClass} />
        </label>
        <label htmlFor="bk-run" className={labelClass}>
          RUN
          <input id="bk-run" inputMode="text" placeholder="12.345.678-5" value={form.run} onChange={(e) => set({ run: e.target.value })} className={inputClass} />
        </label>
        <label htmlFor="bk-phone" className={labelClass}>
          Teléfono
          <input id="bk-phone" type="tel" autoComplete="tel" placeholder="+56 9 1234 5678" value={form.phone} onChange={(e) => set({ phone: e.target.value })} className={inputClass} />
        </label>
        <label htmlFor="bk-email" className={`${labelClass} sm:col-span-2`}>
          Correo (opcional, {emailHint})
          <input id="bk-email" type="email" autoComplete="email" value={form.email} onChange={(e) => set({ email: e.target.value })} className={inputClass} />
        </label>
      </div>

      {/* Campo trampa para bots: invisible para personas. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="bk-website">No completar</label>
        <input id="bk-website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => set({ website: e.target.value })} />
      </div>

      <label htmlFor="bk-consent" className="mt-4 flex cursor-pointer items-start gap-2.5 text-[14px] text-ink-2">
        <input id="bk-consent" type="checkbox" checked={form.consent} onChange={(e) => set({ consent: e.target.checked })} className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--rd-accent-strong))]" />
        <span>
          {MANDATORY_CONSENT_LABEL}{" "}
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              onReadConsent();
            }}
            className="font-medium text-accent-deep underline underline-offset-2"
          >
            (leer)
          </button>
          .
        </span>
      </label>
      <label htmlFor="bk-communications" className="mt-3 flex cursor-pointer items-start gap-2.5 text-[14px] text-ink-2">
        <input id="bk-communications" type="checkbox" checked={form.communications} onChange={(e) => set({ communications: e.target.checked })} className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--rd-accent-strong))]" />
        <span>
          {marketingConsentLabel(clinicName)} <span className="text-ink-3">Puedes cambiarlo cuando quieras.</span>
        </span>
      </label>
    </>
  );
}
