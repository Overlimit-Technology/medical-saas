"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { bySessions } from "@/lib/clinical/closure";
import { Input, Select } from "@/presentation/ui";
import type { VisitProps } from "../ConsultationViewModel";
import { REFERRAL_PRIORITIES, REFERRAL_TARGETS, TECHNIQUES_BY_SPECIALTY } from "../closure.options";
import { ui } from "../consultation.ui";
import { GrowArea } from "./SectionField";

const OTHER = "otra";

/** Mandar a la persona con otro profesional. Sale en el documento, con el motivo. */
export default function Referral({ state, actions, readOnly }: VisitProps) {
  const { closure } = state;
  const { updateClosure } = actions;
  const target = REFERRAL_TARGETS.find((t) => t.label === closure.referTo);
  const [open, setOpen] = useState(Boolean(closure.referTo));
  const [other, setOther] = useState(Boolean(closure.referTo) && !target);
  const shown = open || Boolean(closure.referTo);
  if (readOnly && !closure.referTo) return null;

  const clear = () => {
    setOpen(false);
    setOther(false);
    updateClosure({ referTo: "", referReason: "", referPriority: "normal", referSessions: 0, referTechniques: [] });
  };
  const techniques = target ? TECHNIQUES_BY_SPECIALTY[target.key] : [];

  return (
    <section aria-labelledby="referral-title" className={`${ui.card} !p-4`}>
      <div className="flex min-h-9 items-center justify-between gap-2">
        <h2 id="referral-title" className={ui.cardTitle}>Derivación</h2>
        {readOnly ? null : shown ? (
          <button type="button" onClick={clear} className="inline-flex min-h-8 items-center gap-1 rounded-full px-2 text-[13px] font-medium text-[#4a5c6d] hover:bg-[#e8edf1] hover:text-[#0d1b2a]">
            <X size={13} aria-hidden /> No derivar
          </button>
        ) : (
          <button type="button" onClick={() => setOpen(true)} className={ui.soft}><Plus size={14} aria-hidden /> Derivar</button>
        )}
      </div>
      {shown ? (
        <div className="mt-2.5 flex flex-col gap-3">
          <div>
            <p className={`mb-1.5 ${ui.label}`}>¿Con quién?</p>
            <Select
              ariaLabel="¿Con quién?"
              value={other ? OTHER : closure.referTo}
              disabled={readOnly}
              placeholder="Elegir"
              onChange={(v) => {
                setOther(v === OTHER);
                updateClosure({ referTo: v === OTHER ? "" : v, referSessions: 0, referTechniques: [] });
              }}
              options={[...REFERRAL_TARGETS.map((t) => ({ value: t.label, label: t.label })), { value: OTHER, label: "Otra especialidad" }]}
            />
            {other ? <Input aria-label="Otra especialidad" autoFocus={!closure.referTo} className="mt-2" value={closure.referTo} maxLength={80} disabled={readOnly} placeholder="Cardiología, urgencias…" onChange={(e) => updateClosure({ referTo: e.target.value })} /> : null}
          </div>
          {closure.referTo.trim() ? (
            <>
              <div>
                <label htmlFor="refer-reason" className={`mb-1.5 block ${ui.label}`}>¿Por qué?</label>
                <GrowArea id="refer-reason" rows={2} maxLength={1000} value={closure.referReason} disabled={readOnly} placeholder="Dolor lumbar que no cede con el tratamiento" onChange={(e) => updateClosure({ referReason: e.target.value })} />
              </div>
              <div role="group" aria-label="Con qué urgencia" className="flex flex-wrap gap-1.5">
                {REFERRAL_PRIORITIES.map((p) => <button key={p.value} type="button" disabled={readOnly} aria-pressed={closure.referPriority === p.value} onClick={() => updateClosure({ referPriority: p.value })} className={ui.option(closure.referPriority === p.value)}>{p.label}</button>)}
              </div>
              {bySessions(closure.referTo) ? (
                <div>
                  <p className={`mb-1.5 ${ui.label}`}>Sesiones que sugieres</p>
                  <div role="group" aria-label="Sesiones que sugieres" className="flex flex-wrap gap-1.5">
                    {[5, 10, 15, 20].map((n) => <button key={n} type="button" disabled={readOnly} aria-pressed={closure.referSessions === n} onClick={() => updateClosure({ referSessions: closure.referSessions === n ? 0 : n })} className={ui.option(closure.referSessions === n)}>{n}</button>)}
                  </div>
                </div>
              ) : null}
              {bySessions(closure.referTo) && techniques.length ? (
                <details className="group" open={closure.referTechniques.length > 0}>
                  <summary className="cursor-pointer list-none text-[13.5px] font-medium text-accent-deep hover:underline">Técnicas que sugieres</summary>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {techniques.map((t) => {
                      const on = closure.referTechniques.includes(t);
                      return <button key={t} type="button" disabled={readOnly} aria-pressed={on} onClick={() => updateClosure({ referTechniques: on ? closure.referTechniques.filter((x) => x !== t) : [...closure.referTechniques, t] })} className={ui.option(on)}>{t}</button>;
                    })}
                  </div>
                </details>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
