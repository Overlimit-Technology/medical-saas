"use client";

import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type {
  ConsultationVitalKey,
  ConsultationVitalReading,
} from "@/domain/consultations/entities/Consultation";
import { CONSULTATION_VITALS } from "@/domain/consultations/entities/ConsultationCodes";
import { readVital } from "@/lib/clinical/vitals";
import { evaluateVital, formatRelative, vitalDelta, type VitalFlag } from "../consultation.utils";

type Props = {
  vitalKey: ConsultationVitalKey;
  value: string;
  previous?: ConsultationVitalReading;
  readOnly: boolean;
  onChange: (key: ConsultationVitalKey, value: string) => void;
};

/** Color del borde y del valor segun donde cae la medicion. */
const FLAG_STYLES: Record<VitalFlag, { ring: string; text: string; chip: string }> = {
  empty: { ring: "border-[#dce3e8]", text: "text-[#0d1b2a]", chip: "" },
  normal: { ring: "border-accent/40", text: "text-accent-strong", chip: "bg-accent-mist text-accent-deep" },
  low: { ring: "border-sky-300", text: "text-sky-700", chip: "bg-sky-50 text-sky-700" },
  high: { ring: "border-amber-300", text: "text-amber-700", chip: "bg-amber-50 text-amber-800" },
  invalid: { ring: "border-[#e5484d]", text: "text-[#b91c1c]", chip: "bg-[#fde4e4] text-[#b91c1c]" },
};

const FLAG_LABELS: Record<VitalFlag, string | null> = {
  empty: null,
  normal: "En rango",
  low: "Bajo",
  high: "Alto",
  invalid: "Corregir",
};

const comma = (n: number) => String(n).replace(".", ",");

export default function VitalCard({ vitalKey, value, previous, readOnly, onChange }: Props) {
  const meta = CONSULTATION_VITALS[vitalKey];
  const flag = evaluateVital(vitalKey, value);
  const styles = FLAG_STYLES[flag];
  const reading = readVital(vitalKey, value);
  const delta = vitalDelta(vitalKey, value, previous?.value);
  const referenceLabel = meta.normalMin !== null && meta.normalMax !== null ? `${comma(meta.normalMin)} a ${comma(meta.normalMax)}` : null;

  return (
    <div className={`group relative flex h-full flex-col rounded-2xl border bg-[#ffffff] p-3.5 transition-colors duration-200 ${styles.ring}`}>
      <div className="flex items-start justify-between gap-2">
        <label htmlFor={`vital-${vitalKey}`} className="min-w-0 text-[13px] font-medium leading-snug text-[#34465a]">
          {meta.label}
        </label>
        {FLAG_LABELS[flag] && (
          <span className={`animate-pop-in shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${styles.chip}`}>{FLAG_LABELS[flag]}</span>
        )}
      </div>

      <div className="mt-2 flex items-baseline gap-1.5">
        {/* Texto con teclado numérico: así se escribe con coma y un número imposible no se borra solo. */}
        <input
          id={`vital-${vitalKey}`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          disabled={readOnly}
          placeholder="—"
          onChange={(event) => onChange(vitalKey, event.target.value.replace(/[^\d.,]/g, "").slice(0, 7))}
          aria-invalid={flag === "invalid"}
          aria-describedby={reading.problem ? `vital-${vitalKey}-problem` : undefined}
          className={`w-full min-w-0 border-0 bg-transparent p-0 text-2xl font-semibold tabular-nums outline-none transition-colors placeholder:text-[#c3ced6] focus:ring-0 disabled:text-[#4a5c6d] ${styles.text}`}
        />
        <span className="shrink-0 text-[13px] font-medium text-[#4a5c6d]">{meta.unit === "C" ? "°C" : meta.unit}</span>
      </div>

      {reading.problem ? (
        <div id={`vital-${vitalKey}-problem`} role="alert" className="mt-2 text-[12.5px] leading-snug text-[#b91c1c]">
          <p>{reading.problem}</p>
          {reading.fix && !readOnly ? (
            <button type="button" onClick={() => onChange(vitalKey, reading.fix!)} className="mt-1.5 inline-flex min-h-9 items-center rounded-full border border-[#e5484d]/50 bg-white px-3 text-[13px] font-semibold hover:bg-[#fde4e4]">
              Cambiar a {reading.fix}
            </button>
          ) : null}
        </div>
      ) : (
        <div className="mt-auto flex min-h-[18px] flex-wrap items-center justify-between gap-x-2 pt-2 text-[12px] text-[#4a5c6d]">
          {referenceLabel ? <span>Normal: {referenceLabel}</span> : <span />}
          {delta && previous ? (
            <span
              title={`Anterior: ${comma(previous.value)} ${meta.unit} (${formatRelative(previous.effectiveAt)})`}
              className={`inline-flex items-center gap-0.5 font-medium tabular-nums ${delta.direction === "flat" ? "" : delta.direction === "up" ? "text-amber-700" : "text-sky-700"}`}
            >
              {delta.direction === "flat" ? <Minus size={11} /> : delta.direction === "up" ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
              {delta.label.replace(".", ",")}
            </span>
          ) : previous ? (
            <span className="tabular-nums">Antes: {comma(previous.value)}</span>
          ) : null}
        </div>
      )}
    </div>
  );
}
