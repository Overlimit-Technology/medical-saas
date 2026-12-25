"use client";

import { useEffect, useMemo, useState } from "react";
import type { ConsultationSectionKey } from "@/domain/consultations/entities/Consultation";
import { NOTE_FORMATS, NOTE_HINTS, type AttentionBlock, type AttentionTypeDef } from "@/lib/clinical/attentionTypes";
import { displayValue } from "@/lib/clinical/fieldText";
import type { VisitProps } from "../ConsultationViewModel";
import { COMPLAINT_PHRASES, EXAM_PHRASES, INDICATIONS_BY_SPECIALTY } from "../closure.options";
import { ui } from "../consultation.ui";
import AiAssistCard from "./AiAssistCard";
import AttentionBlocks from "./AttentionBlocks";
import DiagnosisField from "./DiagnosisField";
import { AllergyMentions } from "./RxNotes";
import SectionField, { GrowArea, Optional } from "./SectionField";
import VitalSigns from "./VitalSigns";

const PRIVATE_NOTE_MAX = 1000;
/** Dibujos y tablas: ya se ven arriba, no se repiten en palabras. */
const DRAWN = new Set(["facemap", "odontogram", "portions"]);

function Section({ id, title, hint, children }: { id: string; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={`${ui.card} scroll-mt-32`}>
      <h2 id={`${id}-title`} className={ui.cardTitle}>{title}</h2>
      {hint ? <p className={ui.cardHint}>{hint}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** Partes de una atención larga (nutrición). El encabezado salta a cada una. */
export function partsOf(type: AttentionTypeDef | null): Array<{ id: string; label: string }> {
  if (!type?.steps?.length) return [];
  return [...type.steps.map((s) => ({ id: `part-${s.id}`, label: s.label })), ...(type.blocks.some((b) => b.placement === "closure") ? [{ id: "part-closing", label: "Minuta" }] : []), { id: "visit-indications", label: "Indicaciones" }];
}

/** La nota de hoy, en una sola página: motivo, lo propio de cada especialidad e indicaciones. */
export default function VisitNote({ appointmentId, state, actions, repo, readOnly, photos }: VisitProps & { photos?: React.ReactNode }) {
  const { bootstrap, draft, attention: type, background, allergies } = state;
  const { specialty } = bootstrap.attention;
  const { sections } = draft;
  const classic = !type || Boolean(type.classicStages);

  const field = (key: ConsultationSectionKey, extra: Partial<React.ComponentProps<typeof SectionField>> = {}) => (
    <SectionField sectionKey={key} value={sections[key] ?? ""} readOnly={readOnly} onChange={actions.setSection} {...extra} />
  );
  const blocks = (list: AttentionBlock[], repeatLabel?: string) =>
    type ? <AttentionBlocks type={type} blocks={list} bootstrap={bootstrap} draft={draft} readOnly={readOnly} background={background} repeatLabel={repeatLabel} onChange={actions.setBlocks} /> : null;

  const all = type?.blocks ?? [];
  const steps = type?.steps ?? [];
  const main = all.filter((b) => b.placement !== "closure" && !steps.some((s) => s.id === b.step));
  const closing = all.filter((b) => b.placement === "closure");
  const indications = INDICATIONS_BY_SPECIALTY[specialty];
  const signs = <VitalSigns vitals={draft.vitals} last={bootstrap.history.lastVitals} readOnly={readOnly} onChange={actions.setVitals} />;
  // En piel y ginecología casi nunca se toman todos: quedan a un toque.
  const vitals =
    specialty === "dermo" || specialty === "matroneria" ? (
      <Optional label="Signos vitales" filled={Object.values(draft.vitals).some((v) => v?.trim())} readOnly={readOnly}>
        {signs}
      </Optional>
    ) : (
      signs
    );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Section id="visit-reason" title="Motivo de la consulta">
        {field("chiefComplaint", { hideLabel: true, phrases: COMPLAINT_PHRASES[specialty], placeholder: "En palabras de la persona, qué la trae hoy" })}
      </Section>

      {classic ? (
        <>
          {vitals}
          <Section id="visit-exam" title="Historia y examen">
            <div className="flex flex-col gap-5">
              {field("anamnesis", { label: "Historia", rows: 3, placeholder: "Desde cuándo, cómo ha evolucionado, qué lo empeora o alivia, qué ha tomado…" })}
              {field("physicalExam", { label: "Examen físico", rows: 3, phrases: EXAM_PHRASES, placeholder: "Lo que encuentras al examinar" })}
            </div>
          </Section>
        </>
      ) : type?.vitals ? (
        vitals
      ) : null}

      {steps.map((step) => (
        <div key={step.id} id={`part-${step.id}`} className="flex scroll-mt-32 flex-col gap-4">
          <h2 className="px-1 pt-1 font-display text-[18px] font-bold tracking-[-0.3px] text-[#0d1b2a]">{step.label}</h2>
          {blocks(all.filter((b) => b.step === step.id && b.placement !== "closure"))}
        </div>
      ))}
      {blocks(main)}
      {photos}

      {bootstrap.clinicalAi.enabled ? <AiAssistCard appointmentId={appointmentId} value={sections.aiNotes ?? ""} readOnly={readOnly} onSectionChange={actions.setSection} /> : null}

      {classic ? (
        <Section id="visit-diagnosis" title="Diagnóstico">
          <Diagnosis text={sections.diagnosis ?? ""} code={sections.diagnosisCode ?? ""} readOnly={readOnly} repo={repo} onChange={(text, code) => { actions.setSection("diagnosis", text); if (code !== (sections.diagnosisCode ?? "")) actions.setSection("diagnosisCode", code); }} />
          <div className="mt-3 flex flex-wrap gap-x-1 gap-y-4">
            <Optional label="Procedimiento realizado" filled={Boolean(sections.procedures?.trim())} readOnly={readOnly}>
              {field("procedures", { label: "Procedimiento realizado", placeholder: "Curación, infiltración, retiro de puntos…" })}
            </Optional>
            <Optional label="Lo que se descartó" filled={Boolean(sections.differential?.trim())} readOnly={readOnly}>
              {field("differential", { label: "Lo que se descartó y por qué", placeholder: "Sin signos de compromiso neurológico…" })}
            </Optional>
          </div>
        </Section>
      ) : (
        <EvolutionNote type={type!} blocks={draft.blocks ?? {}} readOnly={readOnly} onChange={actions.setBlocks} />
      )}

      {closing.length ? <div id="part-closing" className="flex scroll-mt-32 flex-col gap-4">{blocks(closing, "Repetir la minuta anterior")}</div> : null}

      <Section id="visit-indications" title="Indicaciones para la casa" hint="La persona se las lleva por escrito.">
        {field("indications", { hideLabel: true, rows: 3, phrases: indications.phrases, placeholder: indications.placeholder })}
        <AllergyMentions text={sections.indications} allergies={allergies.text} />
      </Section>

      <Optional label="Nota privada" filled={Boolean(sections.privateNote?.trim())} readOnly={readOnly}>
        <Section id="visit-private" title="Nota privada" hint="La lee solo el equipo que atiende. No sale en el documento de la persona.">
          {field("privateNote", { hideLabel: true, maxLength: PRIVATE_NOTE_MAX, placeholder: "Algo que quieras recordar" })}
        </Section>
      </Optional>
    </div>
  );
}

/** Trae una vez los diagnósticos que este profesional repite, para tenerlos a un toque. */
function Diagnosis({ repo, ...rest }: Omit<React.ComponentProps<typeof DiagnosisField>, "used"> & Pick<VisitProps, "repo">) {
  const [used, setUsed] = useState<Array<{ text: string; code: string }>>([]);
  useEffect(() => {
    let on = true;
    // Son una ayuda: si no cargan, se escribe igual.
    repo.usedDiagnoses().then((list) => on && setUsed(list), () => undefined);
    return () => {
      on = false;
    };
  }, [repo]);
  return <DiagnosisField {...rest} used={used} />;
}

/** La nota de la especialidad. Lo que ya se marcó arriba se muestra, para no escribirlo dos veces. */
function EvolutionNote({ type, blocks, readOnly, onChange }: { type: AttentionTypeDef; blocks: Record<string, string>; readOnly: boolean; onChange: (values: Record<string, string>) => void }) {
  const format = NOTE_FORMATS[type.noteFormat];
  const noted = useMemo(
    () =>
      type.blocks
        .filter((b) => b.placement !== "closure")
        .flatMap((b) => b.fields)
        .filter((f) => !DRAWN.has(f.kind) && blocks[f.id]?.trim())
        .map((f) => ({ id: f.id, label: f.label, text: displayValue(f, blocks[f.id]) }))
        .filter((f) => f.text),
    [type, blocks],
  );
  if (!format.fields.length) return null;
  return (
    <Section id="visit-note" title={format.fields.length > 1 ? "Nota de hoy" : format.fields[0].label}>
      {noted.length ? (
        <div className="mb-4 rounded-xl bg-[#f4f7f9] px-3.5 py-3 text-[13.5px] leading-relaxed text-[#34465a]">
          <p className="font-semibold text-[#0d1b2a]">Ya anotado</p>
          <p className="line-clamp-4">{noted.map((f) => `${f.label}: ${f.text}`).join(" · ")}</p>
          <p className="mt-1 text-[12.5px] text-[#4a5c6d]">Sale solo en el documento. Escribe aquí lo que falte.</p>
        </div>
      ) : null}
      <div className={`grid gap-x-5 gap-y-5 ${format.fields.length > 1 ? "2xl:grid-cols-2" : ""}`}>
        {format.fields.map((f) => (
          <div key={f.id} className="min-w-0">
            <label htmlFor={`note-${f.id}`} className={format.fields.length > 1 ? `mb-1.5 block ${ui.label}` : "sr-only"}>{f.label}</label>
            <GrowArea id={`note-${f.id}`} rows={3} value={blocks[f.id] ?? ""} disabled={readOnly} placeholder={NOTE_HINTS[type.specialty]?.[f.id] ?? f.placeholder} onChange={(e) => onChange({ [f.id]: e.target.value })} />
          </div>
        ))}
      </div>
    </Section>
  );
}
