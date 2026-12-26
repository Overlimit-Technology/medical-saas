"use client";

import { genderName } from "@/lib/patients/gender";
import { useState } from "react";
import { Calculator, History, Phone, Plus, Sparkles, Wand2 } from "lucide-react";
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
import { gestation } from "@/lib/clinical/fieldText";
import { FOOD_GROUPS, MEAL_TIMES } from "@/lib/clinical/nutritionTypes";
import { ui } from "../consultation.ui";
import AttentionFieldInput, { isFullWidthField } from "./AttentionFieldInput";
import { AllergyMentions } from "./RxNotes";

type Props = {
  type: AttentionTypeDef;
  /** Los que van en esta parte de la pantalla. */
  blocks: AttentionBlock[];
  bootstrap: ConsultationBootstrap;
  draft: ConsultationDraft;
  readOnly: boolean;
  background: PatientBackgroundData | null;
  /** Texto del botón que repite lo anterior. */
  repeatLabel?: string;
  onChange: (values: Record<string, string>) => void;
};

const fmt = (n: number, d = 1) => new Intl.NumberFormat("es-CL", { maximumFractionDigits: d }).format(n);

const TONE: Record<string, string> = {
  low: "bg-[#e0f2fe] text-[#075985]",
  ok: "bg-accent-soft text-accent-deep",
  warn: "bg-[#fcefd6] text-[#8a5a0b]",
  high: "bg-[#fde4e4] text-[#b91c1c]",
};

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
function NutritionCalc({ bootstrap, draft, readOnly, onChange }: Pick<Props, "bootstrap" | "draft" | "readOnly" | "onChange">) {
  const r = nutritionFromBlocks(draft.blocks, bootstrap.patient, bootstrap.previousFields);
  const { patient } = bootstrap;
  const s = r.suggestion;

  const apply = () => {
    if (!s) return;
    onChange({ "nutri.strategy": s.strategy, "nutri.kcalTarget": String(s.kcal), "nutri.protein": String(s.protein), "nutri.carbs": String(s.carbs), "nutri.fat": String(s.fat) });
  };

  return (
    <div className="mt-5 border-t border-[#e8edf1] pt-5">
      <p className="mb-3 text-[13px] text-[#4a5c6d]">
        Se calcula solo con lo que está en su ficha: {patient.age != null ? `${patient.age} años` : "falta la edad"}, {genderName(patient.gender || draft.blocks?.["nutri.sex"]) || "falta el sexo"}.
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

function PortionsTable({ field, value, draft, readOnly, onChange }: { field: AttentionField; value: string } & Pick<Props, "draft" | "readOnly" | "onChange">) {
  const table = parsePortions(value);
  const meals = mealsFrom(draft.blocks?.["nutri.meals"]);
  const target = toNumber(draft.blocks?.["nutri.kcalTarget"]);
  const { totals, kcal } = portionTotals(Object.fromEntries(meals.map((m) => [m, table[m] ?? {}])) as PortionTable);
  const mealName = (key: string) => MEAL_TIMES.find((m) => m.key === key)?.label ?? key;

  const setCell = (meal: string, group: string, raw: string) => {
    const n = raw === "" ? 0 : Math.max(0, Math.min(10, Number(raw.replace(",", "."))));
    if (!Number.isFinite(n)) return;
    const next: PortionTable = { ...table, [meal]: { ...(table[meal as keyof PortionTable] ?? {}), [group]: n } };
    onChange({ [field.id]: JSON.stringify(next) });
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
            title={target ? "" : "Primero anota las calorías al día, en Mediciones"}
            onClick={() => onChange({ [field.id]: JSON.stringify(suggestPortions(meals, target!)) })}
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
          " · anota las calorías al día en Mediciones para comparar"
        )}
        . Las filas son las comidas que marcaste más arriba.
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ riesgo

/** Líneas del Ministerio de Salud que atienden a toda hora. */
const HELP_LINES = [
  { phone: "131", text: "SAMU, si hay peligro ahora" },
  { phone: "*4141", text: "Prevención del suicidio, gratis" },
  { phone: "600 360 7777", text: "Salud Responde" },
];

/** Con riesgo moderado o alto: qué conversar antes de que se vaya. Ayuda, no bloquea. */
function RiskHelp() {
  return (
    <div role="status" className="mt-3 rounded-xl border border-[#e8a020]/60 bg-[#fcefd6] px-3.5 py-3 text-[13.5px] leading-relaxed text-[#0d1b2a]">
      <p>
        <b className="font-semibold">Antes de que se vaya,</b> dejen acordado quién la acompaña, qué hace si se siente peor y cuándo vuelven a hablar.
      </p>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
        {HELP_LINES.map((l) => (
          <li key={l.phone} className="inline-flex items-center gap-1.5">
            <Phone size={13} className="text-[#8a5a0b]" aria-hidden /> <b className="font-semibold tabular-nums">{l.phone}</b> {l.text}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[12.5px] text-[#4a5c6d]">Las tres atienden a toda hora.</p>
    </div>
  );
}

// ------------------------------------------------------------------ bloques

/** La cuenta que toda matrona hace al partir. */
function Gestation({ lastPeriod }: { lastPeriod: string }) {
  const g = gestation(lastPeriod);
  if (!g) return null;
  return (
    <p role="status" className="mt-2 text-[13.5px] text-[#0d1b2a]">
      <b className="font-semibold">Hoy: {g.weeks} {g.weeks === 1 ? "semana" : "semanas"}{g.days ? ` y ${g.days} ${g.days === 1 ? "día" : "días"}` : ""}.</b> Fecha probable de parto: {g.due.split("-").reverse().join("-")}.
    </p>
  );
}

function BlockCard({ block, type, bootstrap, draft, readOnly, background, onChange }: { block: AttentionBlock } & Omit<Props, "blocks" | "repeatLabel">) {
  const [all, setAll] = useState(false);
  const values = draft.blocks ?? {};
  const empty = block.fields.every((f) => !values[f.id]);
  const fichaAllergies = (background?.allergies ?? "").trim();

  const applies = (field: AttentionField) => {
    if (values[field.id]) return true;
    // Solo sirve con la IA conectada.
    if (field.id === "nutri.aiInstructions") return bootstrap.clinicalAi.enabled;
    // El sexo solo se pregunta si la ficha no lo tiene.
    if (field.id === "nutri.sex") return !bootstrap.patient.gender;
    if (!field.showIf) return true;
    const other = values[field.showIf.id] ?? "";
    const chosen = [other, ...parseJsonList(other)];
    return [field.showIf.value].flat().some((v) => chosen.includes(v));
  };
  const fields = block.fields.filter(applies);
  // Primero lo que casi siempre se usa; lo demás queda a un toque.
  const hidden = all ? [] : fields.filter((f) => f.more && !values[f.id]);
  const shown = fields.filter((f) => !hidden.includes(f));
  if (!fields.length) return null;
  if (!shown.length && readOnly) return null;

  // Nada de este grupo se pregunta siempre: queda en una línea hasta que se necesite.
  const before = Object.fromEntries(fields.flatMap((f) => (f.carry && !f.fresh && bootstrap.previousFields[f.id] ? [[f.id, bootstrap.previousFields[f.id]!.value]] : [])));
  if (!shown.length)
    return (
      <section className={`${ui.card} flex flex-wrap items-center justify-between gap-3`} aria-label={block.title}>
        <div className="min-w-0">
          <h3 className={ui.cardTitle}>{block.title}</h3>
          {block.description && <p className={ui.cardHint}>{block.description}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {Object.keys(before).length ? (
            <button type="button" onClick={() => onChange(before)} className={ui.soft}>
              <History size={14} aria-hidden /> Traer lo de la última vez
            </button>
          ) : null}
          <button type="button" onClick={() => setAll(true)} className={ui.soft}>
            <Plus size={14} aria-hidden /> Anotar
          </button>
        </div>
      </section>
    );

  return (
    <section className={ui.card} aria-label={block.title}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className={ui.cardTitle}>{block.title}</h3>
          {block.description && <p className={ui.cardHint}>{block.description}</p>}
        </div>
        {block.example && !readOnly && empty && (
          <button type="button" onClick={() => onChange(block.example!.values)} className={ui.soft}>
            <Sparkles size={13} /> {block.example.label}
          </button>
        )}
      </div>
      <div className={`mt-4 grid gap-x-5 gap-y-5 sm:grid-cols-2 ${shown.length > 5 ? "2xl:grid-cols-3" : ""}`}>
        {shown.map((field) => {
          const value = values[field.id] ?? "";
          const span = isFullWidthField(field) || shown.length === 1 ? "col-span-full" : "";
          if (field.kind === "portions") {
            return (
              <div key={field.id} className={span}>
                <PortionsTable field={field} value={value} draft={draft} readOnly={readOnly} onChange={onChange} />
              </div>
            );
          }
          const extra =
            !readOnly && field.id === "nutri.allergies" && !value && fichaAllergies && !/^sin /i.test(fichaAllergies) ? (
              <button type="button" onClick={() => onChange({ [field.id]: JSON.stringify(parseJsonList(fichaAllergies)) })} className={`${ui.soft} mt-2`}>
                <History size={13} /> Usar las de la ficha: {fichaAllergies}
              </button>
            ) : !readOnly && field.id === "nutri.stageGoals" ? (
              <button type="button" onClick={() => onChange({ [field.id]: JSON.stringify(suggestStageGoals(values)) })} className={`${ui.soft} mt-2`}>
                <Sparkles size={13} /> Sugerir metas según lo conversado
              </button>
            ) : field.id === "psi.risk" && (value === "Moderado" || value === "Alto") ? (
              <RiskHelp />
            ) : field.id === "mat.lmp" && block.id === "pregnancy" && gestation(value) ? (
              <Gestation lastPeriod={value} />
            ) : field.id === "enf.medicine" ? (
              <AllergyMentions what="Vas a administrar" text={value} allergies={fichaAllergies} />
            ) : null;
          return (
            <div key={field.id} className={`min-w-0 ${span}`}>
              <AttentionFieldInput field={field} hideLabel={field.label === block.title && block.fields.length === 1} value={value} previous={bootstrap.previousFields[field.id]} readOnly={readOnly} onChange={(id, v) => onChange({ [id]: v })} />
              {extra}
            </div>
          );
        })}
      </div>
      {hidden.length > 0 && !readOnly ? (
        <button type="button" onClick={() => setAll(true)} className="mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[13.5px] font-medium text-accent-deep transition-colors hover:bg-accent-mist">
          <Plus size={14} aria-hidden /> Más preguntas ({hidden.length})
        </button>
      ) : null}
      {block.fields.some((f) => f.id === "body.weight") && type.specialty === "nutricion" && (
        <NutritionCalc bootstrap={bootstrap} draft={draft} readOnly={readOnly} onChange={onChange} />
      )}
    </section>
  );
}

/** Los datos propios del tipo de atención, con el valor de la última vez al lado. */
export default function AttentionBlocks({ blocks, repeatLabel = "Traer lo de la última vez", ...rest }: Props) {
  const { bootstrap, draft, readOnly, onChange } = rest;
  if (!blocks.length) return null;
  const pending = blocks.flatMap((b) => b.fields).filter((f) => f.carry && !f.fresh && bootstrap.previousFields[f.id] && !draft.blocks?.[f.id]);
  return (
    <>
      {pending.length > 0 && !readOnly && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dashed border-accent/60 bg-accent-mist px-4 py-2.5">
          <p className="text-[13.5px] text-accent-deep">
            {pending.length === 1 ? "Hay 1 dato de la última vez. Al traerlo queda marcado, para que lo cambies si hoy es distinto." : `Hay ${pending.length} datos de la última vez. Al traerlos quedan marcados, para que cambies lo que sea distinto hoy.`}
          </p>
          <button type="button" onClick={() => onChange(Object.fromEntries(pending.map((f) => [f.id, bootstrap.previousFields[f.id].value])))} className={ui.soft}>
            <History size={13} /> {repeatLabel}
          </button>
        </div>
      )}
      {blocks.map((block) => <BlockCard key={block.id} block={block} {...rest} />)}
    </>
  );
}
