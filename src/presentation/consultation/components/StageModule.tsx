"use client";

import { useEffect, useRef } from "react";
import { Calculator, History, Sparkles, Wand2 } from "lucide-react";
import type { ConsultationBootstrap, ConsultationDraft, PatientBackgroundData } from "@/domain/consultations/entities/Consultation";
import type { AttentionBlock, AttentionField, AttentionTypeDef } from "@/lib/clinical/attentionTypes";
import {
  KCAL_PER_PORTION,
  mealsFrom,
  nutritionFromBlocks,
  parseJsonList,
  parsePortions,
  portionTotals,
  suggestPortions,
  suggestStageGoals,
  toNumber,
  type PortionTable,
} from "@/lib/clinical/nutrition";
import { FOOD_GROUPS, MEAL_TIMES } from "@/lib/clinical/nutritionTypes";
import { riseIn } from "@/presentation/ui/fx";
import { ui } from "../consultation.ui";
import AttentionFieldInput, { isFullWidthField } from "./AttentionFieldInput";

type Props = {
  type: AttentionTypeDef;
  bootstrap: ConsultationBootstrap;
  draft: ConsultationDraft;
  readOnly: boolean;
  /** "intake": junto a los antecedentes. "main": evaluación de hoy. "closure": al final (minuta). */
  placement?: "intake" | "main" | "closure";
  /** En flujos guiados, el paso a mostrar. Tiene prioridad sobre `placement`. */
  step?: string;
  background?: PatientBackgroundData | null;
  /** Una columna (por ejemplo en el cierre, que ya tiene el documento al lado). */
  single?: boolean;
  onBlockChange: (id: string, value: string) => void;
};

const fmt = (n: number, d = 1) => new Intl.NumberFormat("es-CL", { maximumFractionDigits: d }).format(n);

const TONE: Record<string, string> = {
  low: "bg-[#e0f2fe] text-[#075985]",
  ok: "bg-accent-soft text-accent-deep",
  warn: "bg-[#fcefd6] text-[#8a5a0b]",
  high: "bg-[#fde4e4] text-[#b91c1c]",
};

/** Bloque ancho (ocupa las dos columnas): tablas, horarios, cálculos, diagramas (rostro, odontograma) o muchos campos. */
function isWideBlock(block: AttentionBlock) {
  return (
    block.fields.length >= 7 ||
    block.fields.some((f) => f.kind === "portions" || f.kind === "mealtimes" || f.kind === "facemap" || f.kind === "odontogram" || f.id === "body.weight")
  );
}

// ------------------------------------------------------------------ cálculos

function CalcBox({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-2xl border border-[#dce3e8] bg-[#f4f7f9] p-4">
      <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-accent-deep">{title}</p>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

/** IMC, gasto y sugerencia de kcal y macros mientras la nutricionista mide. */
function NutritionCalc({ bootstrap, draft, readOnly, onBlockChange }: { bootstrap: ConsultationBootstrap; draft: ConsultationDraft; readOnly: boolean; onBlockChange: Props["onBlockChange"] }) {
  const r = nutritionFromBlocks(draft.blocks, bootstrap.patient, bootstrap.previousFields);
  const { patient } = bootstrap;
  const s = r.suggestion;

  const apply = () => {
    if (!s) return;
    onBlockChange("nutri.strategy", s.strategy);
    onBlockChange("nutri.kcalTarget", String(s.kcal));
    onBlockChange("nutri.protein", String(s.protein));
    onBlockChange("nutri.carbs", String(s.carbs));
    onBlockChange("nutri.fat", String(s.fat));
  };

  return (
    <div className="mt-5 border-t border-[#e8edf1] pt-5">
      <p className="mb-3 text-[13px] text-[#4a5c6d]">
        Cálculo automático · edad {patient.age ?? "sin dato"} · sexo {patient.gender || draft.blocks?.["nutri.sex"] || "sin dato"} (desde la ficha)
      </p>
      <div className="grid gap-3 md:grid-cols-3">
        <CalcBox title={<><Calculator size={14} /> IMC</>}>
          {r.bmi ? (
            <>
              <p className="font-display text-[26px] font-bold leading-none text-[#0d1b2a]">
                {fmt(r.bmi)} <span className="text-[13px] font-medium text-[#4a5c6d]">kg/m²</span>
              </p>
              <span className={`mt-2 inline-block rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${TONE[r.bmiTone ?? "ok"]}`}>{r.bmiLabel}</span>
              {r.healthyMin && r.healthyMax && <p className="mt-2 text-[12.5px] text-[#4a5c6d]">Peso saludable: {fmt(r.healthyMin)} a {fmt(r.healthyMax)} kg</p>}
            </>
          ) : (
            <p className="text-[13px] text-[#4a5c6d]">Falta peso o talla.</p>
          )}
        </CalcBox>
        <CalcBox title="Gasto energético">
          {r.basal ? (
            <dl className="space-y-1 text-[14px] text-[#0d1b2a]">
              <div className="flex justify-between gap-3">
                <dt className="text-[#4a5c6d]">Basal</dt>
                <dd className="font-semibold tabular-nums">{fmt(r.basal, 0)} kcal</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#4a5c6d]">Mantención</dt>
                <dd className="font-semibold tabular-nums">{r.total ? `${fmt(r.total, 0)} kcal` : <span className="font-normal text-[#4a5c6d]">marca la actividad</span>}</dd>
              </div>
            </dl>
          ) : (
            <p className="text-[13px] text-[#4a5c6d]">Necesita peso, talla, edad y sexo.</p>
          )}
        </CalcBox>
        <CalcBox title="Sugerencia según el objetivo">
          {s ? (
            <>
              <p className="text-[14px] text-[#0d1b2a]">
                <b className="tabular-nums">{fmt(s.kcal, 0)} kcal</b> · P {s.protein} g · C {s.carbs} g · G {s.fat} g
              </p>
              <p className="mt-1 text-[12.5px] leading-snug text-[#4a5c6d]">{s.reason}</p>
              {!readOnly && (
                <button type="button" onClick={apply} className={`${ui.soft} mt-2.5`}>
                  <Wand2 size={13} /> Usar esta sugerencia
                </button>
              )}
            </>
          ) : (
            <p className="text-[13px] text-[#4a5c6d]">Aparece con peso, talla, actividad y objetivos.</p>
          )}
        </CalcBox>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ porciones

function PortionsTable({ field, value, draft, readOnly, onBlockChange }: { field: AttentionField; value: string; draft: ConsultationDraft; readOnly: boolean; onBlockChange: Props["onBlockChange"] }) {
  const table = parsePortions(value);
  const meals = mealsFrom(draft.blocks?.["nutri.meals"]);
  const target = toNumber(draft.blocks?.["nutri.kcalTarget"]);
  const { totals, kcal } = portionTotals(Object.fromEntries(meals.map((m) => [m, table[m] ?? {}])) as PortionTable);
  const mealName = (key: string) => MEAL_TIMES.find((m) => m.key === key)?.label ?? key;

  const setCell = (meal: string, group: string, raw: string) => {
    const n = raw === "" ? 0 : Math.max(0, Math.min(10, Number(raw.replace(",", "."))));
    if (!Number.isFinite(n)) return;
    const next: PortionTable = { ...table, [meal]: { ...(table[meal as keyof PortionTable] ?? {}), [group]: n } };
    onBlockChange(field.id, JSON.stringify(next));
  };

  const diff = target ? kcal - target : null;

  return (
    <div className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <p className={`${ui.label} flex-1`}>{field.label}</p>
        {!readOnly && (
          <button
            type="button"
            disabled={!target}
            title={target ? "" : "Define las kilocalorías en Mediciones"}
            onClick={() => onBlockChange(field.id, JSON.stringify(suggestPortions(meals, target!)))}
            className={ui.soft}
          >
            <Sparkles size={13} /> Sugerir distribución
          </button>
        )}
      </div>
      <div className="overflow-x-auto rounded-2xl border border-[#dce3e8]">
        <table className="w-full min-w-[640px] border-collapse text-[14px]">
          <thead>
            <tr className="bg-accent-mist text-[12.5px] font-semibold text-accent-deep">
              <th className="px-3 py-2.5 text-left">Tiempo de comida</th>
              {FOOD_GROUPS.map((g) => (
                <th key={g.key} className="px-2 py-2.5 text-center" title={`${KCAL_PER_PORTION[g.key]} kcal por porción`}>
                  {g.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {meals.map((meal) => (
              <tr key={meal} className="border-t border-[#e8edf1]">
                <td className="px-3 py-1.5 font-medium text-[#0d1b2a]">{mealName(meal)}</td>
                {FOOD_GROUPS.map((g) => (
                  <td key={g.key} className="px-1.5 py-1.5 text-center">
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label={`${g.label} en ${mealName(meal)}`}
                      disabled={readOnly}
                      value={table[meal]?.[g.key] ? String(table[meal]![g.key]).replace(".", ",") : ""}
                      onChange={(e) => setCell(meal, g.key, e.target.value)}
                      placeholder="–"
                      className="h-9 w-14 rounded-lg border border-[#c3ced6] bg-white text-center tabular-nums text-[#0d1b2a] placeholder:text-[#c3ced6] focus:border-accent focus:outline-none focus:ring-[3px] focus:ring-accent/20"
                    />
                  </td>
                ))}
              </tr>
            ))}
            <tr className="border-t-2 border-[#dce3e8] bg-[#f4f7f9] font-semibold text-[#0d1b2a]">
              <td className="px-3 py-2.5">Total al día</td>
              {FOOD_GROUPS.map((g) => (
                <td key={g.key} className="px-2 py-2.5 text-center tabular-nums">{totals[g.key] ? fmt(totals[g.key]) : "–"}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[13px] text-[#4a5c6d]">
        Aproximadamente <b className="tabular-nums text-[#0d1b2a]">{fmt(kcal, 0)} kcal</b>
        {target ? (
          <>
            {" "}de {fmt(target, 0)} definidas
            {diff !== null && Math.abs(diff) > 100 && (
              <span className={diff > 0 ? " font-medium text-[#8a5a0b]" : " font-medium text-[#075985]"}>
                {" "}({diff > 0 ? "+" : ""}
                {fmt(diff, 0)} kcal)
              </span>
            )}
          </>
        ) : (
          " · define las kcal en Mediciones para comparar"
        )}
        . Las filas son los tiempos de comida marcados en el paso 1.
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ bloques

function BlockCard({ block, type, bootstrap, draft, readOnly, background, wide, onBlockChange }: { block: AttentionBlock; wide: boolean } & Omit<Props, "placement" | "step" | "single">) {
  const empty = block.fields.every((f) => !draft.blocks?.[f.id]);
  const useExample = () => {
    if (!block.example) return;
    for (const [id, value] of Object.entries(block.example.values)) {
      if (!draft.blocks?.[id]) onBlockChange(id, value);
    }
  };
  const fichaAllergies = (background?.allergies ?? "").trim();

  return (
    <section data-block className={`${ui.card} ${wide ? "lg:col-span-2" : ""}`}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className={ui.cardTitle}>{block.title}</h3>
          {block.description && <p className={ui.cardHint}>{block.description}</p>}
        </div>
        {block.example && !readOnly && empty && (
          <button type="button" onClick={useExample} className={ui.soft}>
            <Sparkles size={13} /> {block.example.label}
          </button>
        )}
      </div>
      <div className={`mt-5 grid gap-x-5 gap-y-5 sm:grid-cols-2 ${wide ? "xl:grid-cols-3" : ""}`}>
        {block.fields.map((field) => {
          const value = draft.blocks?.[field.id] ?? "";
          // El sexo solo se pregunta si la ficha no lo tiene.
          if (field.id === "nutri.sex" && bootstrap.patient.gender && !value) return null;
          if (field.showIf) {
            const other = draft.blocks?.[field.showIf.id] ?? "";
            const visible = other === field.showIf.value || parseJsonList(other).includes(field.showIf.value);
            if (!visible && !value) return null;
          }
          const span = isFullWidthField(field) ? "col-span-full" : "";
          if (field.kind === "portions") {
            return (
              <div key={field.id} className={span}>
                <PortionsTable field={field} value={value} draft={draft} readOnly={readOnly} onBlockChange={onBlockChange} />
              </div>
            );
          }
          const extra =
            !readOnly && field.id === "nutri.allergies" && !value && fichaAllergies && !/^sin /i.test(fichaAllergies) ? (
              <button type="button" onClick={() => onBlockChange(field.id, JSON.stringify(parseJsonList(fichaAllergies)))} className={`${ui.soft} mt-2`}>
                <History size={13} /> Usar las de la ficha: {fichaAllergies}
              </button>
            ) : !readOnly && field.id === "nutri.stageGoals" ? (
              <button type="button" onClick={() => onBlockChange(field.id, JSON.stringify(suggestStageGoals(draft.blocks)))} className={`${ui.soft} mt-2`}>
                <Sparkles size={13} /> Sugerir metas según lo conversado
              </button>
            ) : null;
          return (
            <div key={field.id} className={span}>
              <AttentionFieldInput field={field} value={value} previous={bootstrap.previousFields[field.id]} readOnly={readOnly} onChange={onBlockChange} />
              {extra}
            </div>
          );
        })}
      </div>
      {block.fields.some((f) => f.id === "body.weight") && type.specialty === "nutricion" && (
        <NutritionCalc bootstrap={bootstrap} draft={draft} readOnly={readOnly} onBlockChange={onBlockChange} />
      )}
    </section>
  );
}

/** Bloques del tipo de atención, en una grilla de dos columnas, con el valor de la última vez al lado. */
export default function StageModule({ type, bootstrap, draft, readOnly, placement = "main", step, background, single, onBlockChange }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const blocks = type.blocks.filter((b) =>
    step ? b.step === step : placement === "main" ? !b.placement && !b.step : b.placement === placement
  );
  useEffect(() => riseIn(ref.current?.querySelectorAll("[data-block]")), [type.key, step]);

  const carried = blocks.flatMap((b) => b.fields).filter((f) => f.carry && bootstrap.previousFields[f.id]);
  const pending = carried.filter((f) => !draft.blocks?.[f.id]);
  const copyPrevious = () => {
    for (const field of pending) onBlockChange(field.id, bootstrap.previousFields[field.id].value);
  };

  if (blocks.length === 0) return null;

  return (
    <div ref={ref} className="space-y-4">
      {pending.length > 0 && !readOnly && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dashed border-accent/60 bg-accent-mist px-4 py-2.5">
          <p className="text-[13.5px] text-accent-deep">
            {pending.length === 1 ? "Hay 1 dato" : `Hay ${pending.length} datos`} de la atención anterior que puedes traer.
          </p>
          <button type="button" onClick={copyPrevious} className={ui.soft}>
            <History size={13} /> {placement === "closure" ? "Repetir la minuta anterior" : "Traer lo de la última vez"}
          </button>
        </div>
      )}
      {/* dense: una tarjeta angosta que viene después rellena el hueco que deja una ancha. */}
      <div className={`grid gap-4 ${single ? "" : "lg:grid-flow-row-dense lg:grid-cols-2"}`}>
        {blocks.map((block) => (
          <BlockCard
            key={block.id}
            block={block}
            type={type}
            bootstrap={bootstrap}
            draft={draft}
            readOnly={readOnly}
            background={background}
            wide={!single && isWideBlock(block)}
            onBlockChange={onBlockChange}
          />
        ))}
      </div>
    </div>
  );
}
