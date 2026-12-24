"use client";

import { CopyPlus, Scale } from "lucide-react";
import type {
  ConsultationBootstrap,
  ConsultationDraft,
  ConsultationVitalKey,
} from "@/domain/consultations/entities/Consultation";
import { CONSULTATION_STAGES, VITALS_LAYOUT } from "../consultation.constants";
import { vitalProblems } from "@/lib/clinical/vitals";
import { computeBmi, evaluateVital, formatRelative } from "../consultation.utils";
import { ui } from "../consultation.ui";
import StagePanel from "./StagePanel";
import VitalCard from "./VitalCard";

type Props = {
  bootstrap: ConsultationBootstrap;
  draft: ConsultationDraft;
  readOnly: boolean;
  onVitalChange: (key: ConsultationVitalKey, value: string) => void;
  onCopyPrevious: () => void;
};

const stage = CONSULTATION_STAGES[1];

const BMI_TONES = {
  low: "border-sky-200 bg-sky-50 text-sky-700",
  normal: "border-accent/30 bg-accent/[0.06] text-accent-strong",
  warn: "border-amber-200 bg-amber-50 text-amber-700",
  high: "border-rose-200 bg-rose-50 text-rose-700",
} as const;

export default function StageVitals({
  bootstrap,
  draft,
  readOnly,
  onVitalChange,
  onCopyPrevious,
}: Props) {
  const { lastVitals } = bootstrap.history;
  const bmi = computeBmi(draft.vitals.weight, draft.vitals.height);
  const measured = Object.values(draft.vitals).filter((value) => value?.trim()).length;
  const hasPrevious = Object.keys(lastVitals).length > 0;
  const lastReading = Object.values(lastVitals)[0];

  // Presión escrita al revés: cada número por separado es posible, los dos juntos no.
  const reversed = vitalProblems(draft.vitals).find((p) => p.label === "Presión");

  const outOfRange = VITALS_LAYOUT.flatMap((group) => group.keys).filter((key) => {
    const flag = evaluateVital(key, draft.vitals[key]);
    return flag === "low" || flag === "high";
  });

  return (
    <StagePanel
      stage={stage}
      aside={
        hasPrevious && !readOnly ? (
          <button
            type="button"
            onClick={onCopyPrevious}
            className={ui.soft}
          >
            <CopyPlus size={14} />
            Traer los últimos valores
          </button>
        ) : null
      }
    >
      <div className="space-y-5">
        {hasPrevious && lastReading && (
          <p className={ui.help}>Se comparan con la última medición, de {formatRelative(lastReading.effectiveAt)}.</p>
        )}

        {VITALS_LAYOUT.map((group, groupIndex) => (
          <div key={group.title}>
            <p className="mb-2.5 text-[13px] font-semibold text-[#34465a]">
              {group.title}
            </p>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {group.keys.map((key, index) => (
                <div
                  key={key}
                  className="animate-rise-in"
                  style={{ animationDelay: `${groupIndex * 70 + index * 45}ms` }}
                >
                  <VitalCard
                    vitalKey={key}
                    value={draft.vitals[key] ?? ""}
                    previous={lastVitals[key]}
                    readOnly={readOnly}
                    onChange={onVitalChange}
                  />
                </div>
              ))}

              {group.keys.includes("height") && (
                <div
                  className={`animate-rise-in flex flex-col justify-center rounded-2xl border p-3.5 transition-colors duration-300 ${
                    bmi ? BMI_TONES[bmi.tone] : "border-dashed border-[#c3ced6] bg-[#f4f7f9]"
                  }`}
                  style={{ animationDelay: "160ms" }}
                >
                  <p className="flex items-center gap-1.5 text-[13px] font-semibold opacity-90">
                    <Scale size={11} /> IMC
                  </p>
                  {bmi ? (
                    <>
                      <p className="mt-2 text-2xl font-semibold tabular-nums">{String(bmi.value).replace(".", ",")}</p>
                      <p className="text-xs font-medium">{bmi.label}</p>
                    </>
                  ) : (
                    <p className={`${ui.help} mt-2`}>Escribe peso y talla y se calcula solo.</p>
                  )}
                </div>
              )}
            </div>
            {group.keys.includes("systolicBp") && reversed ? (
              <div role="alert" className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-[#e5484d]/50 bg-[#fde4e4] px-4 py-2.5 text-[13.5px] text-[#b91c1c]">
                <span>{reversed.problem}</span>
                {reversed.fix && !readOnly ? (
                  <button
                    type="button"
                    onClick={() => (Object.entries(reversed.fix!) as Array<[ConsultationVitalKey, string]>).forEach(([key, value]) => onVitalChange(key, value))}
                    className="inline-flex min-h-9 items-center rounded-full border border-[#e5484d]/50 bg-white px-3 text-[13px] font-semibold hover:bg-[#fde4e4]"
                  >
                    Darlas vuelta
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ))}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#f4f7f9] px-4 py-3 text-[14px]">
          <p className="text-[#4a5c6d]">
            {measured === 0
              ? "Sin mediciones registradas en esta consulta."
              : `${measured} ${measured === 1 ? "medición registrada" : "mediciones registradas"}.`}
          </p>
          {outOfRange.length > 0 && (
            <p className="animate-pop-in font-medium text-amber-800">
              {outOfRange.length} fuera de lo normal
            </p>
          )}
        </div>
      </div>
    </StagePanel>
  );
}
