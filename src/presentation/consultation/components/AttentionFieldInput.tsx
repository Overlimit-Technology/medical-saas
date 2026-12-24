"use client";

import { DateField } from "@/presentation/ui/DateField";
import { useEffect, useRef, useState } from "react";
import { Check, History, Plus, X } from "lucide-react";
import type { AttentionField } from "@/lib/clinical/attentionTypes";
import { parseJsonList, parsePortions } from "@/lib/clinical/nutrition";
import { readMeasure } from "@/lib/clinical/vitals";
import { FOOD_GROUPS, MEAL_TIMES } from "@/lib/clinical/nutritionTypes";
import type { PreviousFieldValue } from "@/domain/consultations/entities/Consultation";
import { formatRelative } from "../consultation.utils";
import { summarizeFaceMap } from "@/lib/clinical/faceMap";
import FaceMapInput from "./FaceMapInput";
import { summarizeOdontogram } from "@/lib/clinical/odontogram";
import OdontogramInput from "./OdontogramInput";
import { ui } from "../consultation.ui";

type Props = {
  field: AttentionField;
  value: string;
  previous?: PreviousFieldValue;
  readOnly: boolean;
  onChange: (id: string, value: string) => void;
};

const numberFormat = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });

export const parseList = (value: string): string[] => parseJsonList(value);

/** Campos que ocupan toda la fila de la tarjeta. */
export function isFullWidthField(field: AttentionField) {
  if (field.width === "half") return false;
  return field.width === "full" || ["longtext", "checklist", "scale", "chips", "mealtimes", "portions", "facemap", "odontogram"].includes(field.kind);
}

const mealLabel = (key: string) => MEAL_TIMES.find((m) => m.key === key)?.label ?? key;

function parseMeals(value: string): Record<string, string> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** Lista de etiquetas: se escribe y Enter, o se toca una sugerencia. */
function ChipsInput({ id, value, options, readOnly, onChange }: { id: string; value: string; options: string[]; readOnly: boolean; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState("");
  const items = parseList(value);
  const save = (next: string[]) => onChange(next.length ? JSON.stringify(next) : "");
  const add = (raw: string) => {
    const text = raw.trim().replace(/\s+/g, " ");
    if (!text || items.some((i) => i.toLowerCase() === text.toLowerCase())) return;
    save([...items, text]);
  };
  const remove = (item: string) => save(items.filter((i) => i !== item));
  const suggestions = options.filter((o) => !items.some((i) => i.toLowerCase() === o.toLowerCase()));
  return (
    <div>
      <div
        className={`flex min-h-11 flex-wrap items-center gap-1.5 rounded-xl border border-[#c3ced6] px-2 py-1.5 transition-[border-color,box-shadow] focus-within:border-accent focus-within:ring-[3px] focus-within:ring-accent/20 ${readOnly ? "bg-[#f4f7f9]" : "bg-white"}`}
      >
        {items.map((item) => (
          <span key={item} className="inline-flex items-center gap-1 rounded-full bg-accent-soft py-1 pl-3 pr-1.5 text-[13px] font-medium text-[#0d1b2a]">
            {item}
            {!readOnly && (
              <button type="button" onClick={() => remove(item)} aria-label={`Quitar ${item}`} className="rounded-full p-0.5 text-accent-deep hover:bg-accent/30">
                <X size={12} />
              </button>
            )}
          </span>
        ))}
        {!readOnly && (
          <input
            id={id}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") {
                e.preventDefault();
                add(draft);
                setDraft("");
              } else if (e.key === "Backspace" && !draft && items.length) remove(items[items.length - 1]);
            }}
            onBlur={() => {
              if (draft.trim()) {
                add(draft);
                setDraft("");
              }
            }}
            placeholder={items.length ? "Agregar otro…" : "Escribe y presiona Enter"}
            className="h-8 min-w-[150px] flex-1 border-0 bg-transparent px-1.5 text-[14.5px] text-[#0d1b2a] outline-none placeholder:text-[#8c9aa8]"
          />
        )}
      </div>
      {!readOnly && suggestions.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {suggestions.map((o) => (
            <button key={o} type="button" onClick={() => add(o)} className={ui.quick}>
              <Plus size={12} /> {o}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Tiempos de comida con su horario aproximado. */
function MealTimesInput({ value, readOnly, onChange }: { value: string; readOnly: boolean; onChange: (v: string) => void }) {
  const meals = parseMeals(value);
  const save = (next: Record<string, string>) => onChange(Object.keys(next).length ? JSON.stringify(next) : "");
  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {MEAL_TIMES.map((m) => {
        const on = m.key in meals;
        return (
          <div
            key={m.key}
            className={`flex h-11 items-center gap-2 rounded-xl border pl-3 pr-1.5 transition-colors ${on ? "border-accent bg-accent-mist" : "border-[#c3ced6] bg-white"}`}
          >
            <button
              type="button"
              role="checkbox"
              aria-checked={on}
              disabled={readOnly}
              onClick={() => {
                const next = { ...meals };
                if (on) delete next[m.key];
                else next[m.key] = m.time;
                // Mantiene el orden del día.
                save(Object.fromEntries(MEAL_TIMES.filter((x) => x.key in next).map((x) => [x.key, next[x.key]])));
              }}
              className="flex flex-1 items-center gap-2 text-left text-[14px] font-medium text-[#0d1b2a]"
            >
              <span className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md border ${on ? "border-accent bg-accent text-on-accent" : "border-[#8c9aa8] bg-white"}`}>
                {on && <Check size={12} strokeWidth={3} />}
              </span>
              {m.label}
            </button>
            {on && (
              <input
                type="time"
                value={meals[m.key]}
                disabled={readOnly}
                onChange={(e) => save({ ...meals, [m.key]: e.target.value })}
                className="h-8 w-[96px] rounded-lg border border-[#c3ced6] bg-white px-2 text-[13px] tabular-nums text-[#0d1b2a] focus:border-accent focus:outline-none"
                aria-label={`Horario de ${m.label}`}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Texto corto de un valor guardado, para el "antes" y los resúmenes. */
export function displayValue(field: AttentionField, value: string) {
  if (!value) return "";
  if (field.kind === "checklist" || field.kind === "chips") return parseList(value).join(", ");
  if (field.kind === "mealtimes") {
    return Object.entries(parseMeals(value))
      .map(([k, t]) => `${mealLabel(k)} ${t}`)
      .join(" · ");
  }
  if (field.kind === "facemap") return summarizeFaceMap(value);
  if (field.kind === "odontogram") return summarizeOdontogram(value);
  if (field.kind === "portions") {
    const table = parsePortions(value);
    return Object.entries(table)
      .map(([meal, row]) => {
        const parts = FOOD_GROUPS.filter((g) => (row?.[g.key] ?? 0) > 0).map((g) => `${row![g.key]} ${g.label.toLowerCase()}`);
        return parts.length ? `${mealLabel(meal)}: ${parts.join(", ")}` : "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (field.kind === "checkbox") return value === "true" ? "Sí" : "No";
  if (field.kind === "number" || field.kind === "scale") {
    const n = Number(value.replace(",", "."));
    return Number.isFinite(n) ? `${numberFormat.format(n)}${field.unit ? ` ${field.unit}` : field.kind === "scale" ? `/${field.max ?? 10}` : ""}` : value;
  }
  if (field.kind === "date") {
    const d = new Date(`${value}T12:00:00`);
    return Number.isNaN(d.valueOf()) ? value : d.toLocaleDateString("es-CL", { dateStyle: "medium" });
  }
  return value;
}

function PreviousChip({ field, value, previous }: { field: AttentionField; value: string; previous?: PreviousFieldValue }) {
  if (!previous || !field.carry) return null;
  const before = displayValue(field, previous.value);
  if (!before) return null;
  let delta: React.ReactNode = null;
  if ((field.kind === "number" || field.kind === "scale") && value) {
    const a = Number(previous.value.replace(",", "."));
    const b = Number(value.replace(",", "."));
    if (Number.isFinite(a) && Number.isFinite(b) && a !== b) {
      const diff = b - a;
      delta = (
        <span className={`font-semibold ${diff > 0 ? "text-[#8a5a0b]" : "text-accent-deep"}`}>
          {diff > 0 ? "+" : ""}
          {numberFormat.format(diff)}
        </span>
      );
    }
  }
  return (
    <span
      className="inline-flex max-w-full items-center gap-1 truncate rounded-full bg-[#e8edf1] px-2 py-0.5 text-[11.5px] font-medium text-[#34465a]"
      title={`Registrado ${formatRelative(previous.at)}`}
    >
      <History size={11} className="shrink-0" /> Antes: {before} {delta}
    </span>
  );
}

export default function AttentionFieldInput({ field, value, previous, readOnly, onChange }: Props) {
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const node = areaRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.max(node.scrollHeight, 76)}px`;
  }, [value]);

  const set = (next: string) => onChange(field.id, next);
  const id = `field-${field.id}`;
  const measure = readMeasure(field, value);

  let control: React.ReactNode;
  switch (field.kind) {
    case "longtext":
      control = (
        <textarea id={id} ref={areaRef} rows={2} value={value} disabled={readOnly} placeholder={field.placeholder} onChange={(e) => set(e.target.value)} className={`${ui.textarea} overflow-hidden`} />
      );
      break;
    case "number":
      control = (
        <div className="relative">
          <input
            id={id}
            type="text"
            inputMode="decimal"
            value={value}
            disabled={readOnly}
            placeholder={field.placeholder ?? (field.min !== undefined ? `${field.min} a ${field.max}` : "")}
            onChange={(e) => set(e.target.value.replace(/[^\d.,-]/g, ""))}
            aria-invalid={Boolean(measure.problem)}
            aria-describedby={measure.problem ? `${id}-problem` : undefined}
            className={`${ui.input} tabular-nums ${field.unit ? "pr-[72px]" : ""} ${measure.problem ? "!border-[#e5484d]" : ""}`}
          />
          {field.unit && <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[13px] text-[#4a5c6d]">{field.unit}</span>}
        </div>
      );
      break;
    case "date":
      control = <DateField id={id} value={value} disabled={readOnly} onChange={(v) => set(v)} />;
      break;
    case "checkbox":
      control = (
        <div className="flex gap-1.5" role="radiogroup" aria-labelledby={`${id}-label`}>
          {[
            { v: "true", label: "Sí" },
            { v: "false", label: "No" },
          ].map((o) => (
            <button key={o.v} type="button" role="radio" aria-checked={value === o.v} disabled={readOnly} onClick={() => set(value === o.v ? "" : o.v)} className={ui.option(value === o.v)}>
              {o.label}
            </button>
          ))}
        </div>
      );
      break;
    case "list":
      control = (
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-labelledby={`${id}-label`}>
          {(field.options ?? []).map((option) => {
            const on = value === option;
            return (
              <button key={option} type="button" role="radio" aria-checked={on} disabled={readOnly} onClick={() => set(on ? "" : option)} className={ui.option(on)}>
                {option}
              </button>
            );
          })}
        </div>
      );
      break;
    case "checklist": {
      const selected = parseList(value);
      const toggle = (option: string) => {
        const next = selected.includes(option) ? selected.filter((o) => o !== option) : [...selected, option];
        set(next.length ? JSON.stringify(next) : "");
      };
      control = (
        <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby={`${id}-label`}>
          {(field.options ?? []).map((option) => {
            const on = selected.includes(option);
            return (
              <button key={option} type="button" role="checkbox" aria-checked={on} disabled={readOnly} onClick={() => toggle(option)} className={ui.option(on)}>
                {on && <Check size={14} strokeWidth={2.6} />}
                {option}
              </button>
            );
          })}
        </div>
      );
      break;
    }
    case "scale": {
      const min = field.min ?? 0;
      const max = field.max ?? 10;
      const current = value === "" ? null : Number(value);
      const steps = Array.from({ length: max - min + 1 }, (_, i) => min + i);
      control = (
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-labelledby={`${id}-label`}>
          {steps.map((n) => {
            const on = current === n;
            // De verde a rojo para el dolor; turquesa para el resto.
            const pain = field.id === "pain.eva" || field.id === "kine.painEnd";
            const hue = pain ? 140 - ((n - min) / (max - min || 1)) * 140 : null;
            return (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={readOnly}
                onClick={() => set(on ? "" : String(n))}
                className={`flex h-9 min-w-9 items-center justify-center rounded-full border text-[14px] font-semibold tabular-nums transition-colors duration-150 ${
                  on ? "border-transparent text-white" : "border-[#c3ced6] bg-white text-[#1f3142] hover:border-accent hover:bg-accent-mist"
                }`}
                style={on ? { background: hue !== null ? `hsl(${hue} 65% 40%)` : "rgb(var(--rd-accent-strong))" } : undefined}
              >
                {n}
              </button>
            );
          })}
        </div>
      );
      break;
    }
    case "chips":
      control = <ChipsInput id={id} value={value} options={field.options ?? []} readOnly={readOnly} onChange={set} />;
      break;
    case "mealtimes":
      control = <MealTimesInput value={value} readOnly={readOnly} onChange={set} />;
      break;
    case "facemap":
      control = <FaceMapInput id={id} value={value} previousValue={previous?.value} readOnly={readOnly} onChange={set} />;
      break;
    case "odontogram":
      control = <OdontogramInput id={id} value={value} previousValue={previous?.value} readOnly={readOnly} onChange={set} />;
      break;
    default:
      control = <input id={id} type="text" value={value} disabled={readOnly} placeholder={field.placeholder} onChange={(e) => set(e.target.value)} className={ui.input} />;
  }

  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
        <label id={`${id}-label`} htmlFor={id} className={ui.label}>
          {field.label}
        </label>
        <PreviousChip field={field} value={value} previous={previous} />
      </div>
      {field.help && <p className={`${ui.help} -mt-0.5 mb-2`}>{field.help}</p>}
      {control}
      {measure.problem ? (
        <div id={`${id}-problem`} role="alert" className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-[#b91c1c]">
          <span>{measure.problem}</span>
          {measure.fix && !readOnly ? (
            <button type="button" onClick={() => set(measure.fix!)} className="inline-flex min-h-9 items-center rounded-full border border-[#e5484d]/50 bg-white px-3 text-[13px] font-semibold hover:bg-[#fde4e4]">
              Cambiar a {measure.fix}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
