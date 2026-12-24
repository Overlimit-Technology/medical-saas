"use client";

import { Sparkles } from "lucide-react";
import { SettingPage, SettingWait, ToggleCard, useSetting } from "../kit";

const HOW = ["Dictas o pegas lo que se conversó en la consulta.", "Tocas «Proponer nota» y Zensya la redacta.", "La revisas, la corriges y firmas. Sin tu firma no queda nada."];

/** Atención y servicios › IA en la ficha. */
export default function ClinicalAiSettings() {
  const { value, error, state, load, save } = useSetting("/api/clinic-settings/clinical-ai", (j) => ({ enabled: Boolean(j.enabled), ready: j.ready !== false }));
  return (
    <SettingPage id="clinical-ai" state={state}>
      {!value ? (
        <SettingWait error={error} onRetry={load} />
      ) : (
        <ToggleCard icon={Sparkles} title="Usar la IA en la ficha" hint="Para escribir menos: dictas y Zensya propone la nota de la consulta." checked={value.enabled} onChange={(enabled) => void save({ enabled })}>
          <ol className="zs-inset flex flex-col gap-2 rounded-2xl px-4 py-3.5 text-[15px] text-ink">
            {HOW.map((step, i) => <li key={step}><b className="font-semibold">{i + 1}.</b> {step}</li>)}
          </ol>
          {value.ready ? null : (
            <p className="rounded-2xl bg-amber-50 px-4 py-3 text-[14.5px] leading-relaxed text-amber-900">Zensya todavía no conecta la IA: por ahora se puede dictar, pero la nota sugerida no sale.</p>
          )}
        </ToggleCard>
      )}
    </SettingPage>
  );
}
