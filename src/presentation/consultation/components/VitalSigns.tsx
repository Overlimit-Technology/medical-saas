"use client";

import type { ConsultationVitalKey, ConsultationVitalReading } from "@/domain/consultations/entities/Consultation";
import { CONSULTATION_VITALS } from "@/domain/consultations/entities/ConsultationCodes";
import { readVital, vitalProblems } from "@/lib/clinical/vitals";
import { computeBmi, evaluateVital, formatDate, type VitalFlag } from "../consultation.utils";
import { ui } from "../consultation.ui";

type Values = Partial<Record<ConsultationVitalKey, string>>;
type Props = {
  vitals: Values;
  /** La última medición de cada una, para comparar. No se copia: sería anotar hoy algo que no se midió. */
  last: Partial<Record<ConsultationVitalKey, ConsultationVitalReading>>;
  readOnly: boolean;
  onChange: (values: Values) => void;
};

const NAMES: Record<ConsultationVitalKey, string> = {
  systolicBp: "Presión",
  diastolicBp: "Presión",
  heartRate: "Pulso",
  oxygenSaturation: "Saturación",
  temperature: "Temperatura",
  respiratoryRate: "Respiración",
  weight: "Peso",
  height: "Talla",
  painScale: "Dolor",
  glucose: "Glicemia",
};
/** En el orden en que se toman. La presión va primero y lleva sus dos números juntos. */
const ORDER: ConsultationVitalKey[] = ["heartRate", "oxygenSaturation", "temperature", "respiratoryRate", "weight", "height", "glucose", "painScale"];

const comma = (n: number) => String(n).replace(".", ",");
const unitOf = (key: ConsultationVitalKey) => ({ C: "°C", pts: "de 10" } as Record<string, string>)[CONSULTATION_VITALS[key].unit] ?? CONSULTATION_VITALS[key].unit;

const BORDER: Record<VitalFlag, string> = {
  empty: "border-[#c3ced6]",
  normal: "border-[#c3ced6]",
  low: "border-[#0284c7]",
  high: "border-[#e8a020]",
  invalid: "border-[#e5484d]",
};

function NumberInput({ vitalKey, paired, value, readOnly, className, onChange }: { vitalKey: ConsultationVitalKey; paired: boolean; value: string; readOnly: boolean; className: string; onChange: (v: string) => void }) {
  const problem = readVital(vitalKey, value).problem;
  return (
    // Texto con teclado numérico: así se escribe con coma y un número imposible no se borra solo.
    <input
      id={`vital-${vitalKey}`}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      // Sola, se llama como se lee en pantalla («Pulso»); la presión tiene dos números y cada uno lleva su nombre.
      aria-label={paired ? CONSULTATION_VITALS[vitalKey].label : undefined}
      aria-invalid={Boolean(problem)}
      aria-describedby={problem ? `vital-${vitalKey}-problem` : undefined}
      value={value}
      disabled={readOnly}
      placeholder="–"
      onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, "").slice(0, 7))}
      className={`min-w-0 border-0 bg-transparent p-0 text-[18px] font-semibold leading-7 tabular-nums text-[#0d1b2a] outline-none placeholder:text-[#8c9aa8] focus:ring-0 disabled:text-[#4a5c6d] ${className}`}
    />
  );
}

function Fix({ text, onClick }: { text: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mt-1 inline-flex min-h-8 items-center rounded-full border border-[#e5484d]/50 bg-white px-2.5 text-[12.5px] font-semibold text-[#b91c1c] hover:bg-[#fde4e4]">
      {text}
    </button>
  );
}

function Tile({ name, keys, vitals, last, readOnly, onChange }: Props & { name: string; keys: ConsultationVitalKey[] }) {
  const flags = keys.map((k) => evaluateVital(k, vitals[k]));
  const flag = (["invalid", "high", "low"] as const).find((f) => flags.includes(f)) ?? flags[0];
  const readings = keys.map((k) => ({ key: k, ...readVital(k, vitals[k]) }));
  const problem = readings.find((r) => r.problem);
  // Cada número por separado es posible y los dos juntos no: la presión quedó al revés.
  const reversed = keys.length > 1 ? vitalProblems(vitals).find((p) => p.label === "Presión") : undefined;
  const before = keys.map((k) => last[k]);
  const beforeText = before.every(Boolean) ? before.map((r) => comma(r!.value)).join("/") : "";
  const canReuse = keys[0] === "height" && !vitals.height?.trim() && beforeText && !readOnly;
  return (
    <div className={`flex min-w-0 flex-col rounded-xl border bg-[#ffffff] px-3 pb-2 pt-1.5 transition-colors ${keys.length > 1 ? "sm:col-span-2" : ""} focus-within:border-accent focus-within:ring-[3px] focus-within:ring-accent/20 ${reversed ? BORDER.invalid : BORDER[flag]}`}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={`vital-${keys[0]}`} className="truncate text-[12.5px] font-medium text-[#34465a]">{name}</label>
        {flag === "high" || flag === "low" ? <span className={`shrink-0 text-[12px] font-semibold ${flag === "high" ? "text-[#8a5a0b]" : "text-[#075985]"}`}>{flag === "high" ? "Alto" : "Bajo"}</span> : null}
      </div>
      <div className="flex items-baseline gap-1">
        {keys.map((k, i) => (
          <span key={k} className={`flex min-w-0 items-baseline gap-1 ${keys.length > 1 ? "" : "flex-1"}`}>
            {i > 0 ? <span className="text-[18px] text-[#8c9aa8]" aria-hidden>/</span> : null}
            <NumberInput vitalKey={k} paired={keys.length > 1} value={vitals[k] ?? ""} readOnly={readOnly} className={keys.length > 1 ? "w-[3.2ch] shrink-0" : "w-full flex-1"} onChange={(v) => onChange({ [k]: v })} />
          </span>
        ))}
        <span className="ml-auto shrink-0 text-[12px] text-[#4a5c6d]">{unitOf(keys[0])}</span>
      </div>
      {problem || reversed ? (
        <div id={problem ? `vital-${problem.key}-problem` : undefined} role="alert" className="text-[12.5px] leading-snug text-[#b91c1c]">
          {problem?.problem ?? reversed!.problem}
          {readOnly ? null : problem?.fix ? (
            <Fix text={`Cambiar a ${problem.fix}`} onClick={() => onChange({ [problem.key]: problem.fix! })} />
          ) : reversed?.fix ? (
            <Fix text="Darlas vuelta" onClick={() => onChange(reversed.fix!)} />
          ) : null}
        </div>
      ) : canReuse ? (
        <button type="button" onClick={() => onChange({ height: beforeText })} className="self-start text-[12px] font-semibold text-accent-deep hover:underline">Usar {beforeText}</button>
      ) : (
        <p className="min-h-[18px] truncate text-[12px] text-[#4a5c6d]" title={beforeText ? `Medido el ${formatDate(before[0]!.effectiveAt)}` : undefined}>{beforeText ? `Antes: ${beforeText}` : ""}</p>
      )}
    </div>
  );
}

const BMI_TONE = { low: "text-[#075985]", normal: "text-accent-deep", warn: "text-[#8a5a0b]", high: "text-[#b91c1c]" } as const;

/** Signos vitales: una sola tarjeta, un número por casilla. Avisa lo que está fuera de lo normal y no deja firmar lo imposible. */
export default function VitalSigns(props: Props) {
  const bmi = computeBmi(props.vitals.weight, props.vitals.height);
  return (
    <section className={ui.card} aria-labelledby="visit-vitals">
      <h2 id="visit-vitals" className={ui.cardTitle}>Signos vitales</h2>
      <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(122px,1fr))] gap-2">
        <Tile {...props} name={NAMES.systolicBp} keys={["systolicBp", "diastolicBp"]} />
        {ORDER.map((key) => <Tile key={key} {...props} name={NAMES[key]} keys={[key]} />)}
        {bmi ? (
          <div className="flex min-w-0 flex-col rounded-xl bg-[#f4f7f9] px-3 pb-2 pt-1.5">
            <p className="text-[12.5px] font-medium text-[#34465a]">IMC</p>
            <p className="text-[18px] font-semibold leading-7 tabular-nums text-[#0d1b2a]">{comma(bmi.value)}</p>
            <p className={`truncate text-[12px] font-semibold ${BMI_TONE[bmi.tone]}`}>{bmi.label}</p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
