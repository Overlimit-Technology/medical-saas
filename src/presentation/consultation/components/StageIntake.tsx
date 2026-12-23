"use client";

import { useState } from "react";
import { Check, Loader2, TriangleAlert } from "lucide-react";
import type {
  ConsultationBootstrap,
  ConsultationDraft,
  ConsultationSectionKey,
  PatientBackgroundData,
} from "@/domain/consultations/entities/Consultation";
import type { SaveState } from "../ConsultationViewModel";
import { CONSULTATION_STAGES } from "../consultation.constants";
import { ui } from "../consultation.ui";
import SectionField from "./SectionField";
import StagePanel from "./StagePanel";

type Props = {
  bootstrap: ConsultationBootstrap;
  draft: ConsultationDraft;
  readOnly: boolean;
  background: PatientBackgroundData | null;
  backgroundState: SaveState;
  onSectionChange: (key: ConsultationSectionKey, value: string) => void;
  onBackgroundChange: (key: keyof Omit<PatientBackgroundData, "updatedAt">, value: string) => void;
  /** Frases del motivo según la especialidad. */
  complaintPhrases?: string[];
  /** Etapa a mostrar: en especialidades la recepción lleva el nombre del paso. */
  stageMeta?: (typeof CONSULTATION_STAGES)[number];
};

const BACKGROUND_FIELDS: Array<{ key: keyof Omit<PatientBackgroundData, "updatedAt">; label: string; placeholder: string; quick: string; alert?: boolean }> = [
  { key: "allergies", label: "Alergias", placeholder: "Penicilina, AINE, látex…", quick: "Sin alergias conocidas", alert: true },
  { key: "diseases", label: "Enfermedades", placeholder: "Hipertensión, diabetes tipo 2…", quick: "Sin enfermedades crónicas" },
  { key: "medications", label: "Medicamentos", placeholder: "Losartán 50 mg cada 12 h…", quick: "Sin medicación habitual" },
  { key: "surgeries", label: "Cirugías", placeholder: "Apendicectomía 2015…", quick: "Sin cirugías" },
  { key: "contraindications", label: "Contraindicaciones", placeholder: "Marcapasos: no usar electroterapia…", quick: "Sin contraindicaciones", alert: true },
];

function SaveBadge({ state }: { state: SaveState }) {
  if (state === "saving" || state === "pending") {
    return (
      <span className="inline-flex items-center gap-1 text-[12.5px] text-[#4a5c6d]">
        <Loader2 size={12} className="animate-spin" /> Guardando
      </span>
    );
  }
  if (state === "saved") {
    return (
      <span className="inline-flex items-center gap-1 text-[12.5px] text-accent-deep">
        <Check size={12} strokeWidth={3} /> Guardado
      </span>
    );
  }
  if (state === "error") return <span className="text-[12.5px] text-[#b91c1c]">No se guardó</span>;
  return null;
}

function BackgroundCard({ background, state, readOnly, onChange }: { background: PatientBackgroundData; state: SaveState; readOnly: boolean; onChange: Props["onBackgroundChange"] }) {
  // Solo al abrir: si nunca se guardaron y traen texto, vienen de consultas anteriores. Al editar, el aviso se va.
  const [inheritedAtStart] = useState(() => !background.updatedAt && Boolean(background.allergies || background.medications));
  const inherited = inheritedAtStart && state === "idle";
  return (
    <section className={ui.card}>
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className={ui.cardTitle}>Antecedentes</h3>
          <p className={ui.cardHint}>Se comparten con todas las fichas del paciente.</p>
        </div>
        <SaveBadge state={state} />
      </div>
      {inherited && (
        <p className="mt-3 flex items-start gap-1.5 rounded-xl bg-[#fcefd6] px-3 py-2 text-[13px] text-[#8a5a0b]">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" /> Vienen de la última consulta. Confírmalos con el paciente.
        </p>
      )}
      <div className="mt-5 grid gap-x-5 gap-y-4 sm:grid-cols-2">
        {BACKGROUND_FIELDS.map((f) => {
          const value = background[f.key] ?? "";
          const isAlert = f.alert && value.trim() && !/^sin /i.test(value.trim());
          return (
            <div key={f.key} className="min-w-0">
              <label htmlFor={`bg-${f.key}`} className={`mb-1.5 block ${ui.label} ${isAlert ? "!text-[#b91c1c]" : ""}`}>
                {f.label}
              </label>
              <textarea
                id={`bg-${f.key}`}
                rows={2}
                value={value}
                disabled={readOnly}
                placeholder={f.placeholder}
                onChange={(e) => onChange(f.key, e.target.value)}
                className={`${ui.textarea} ${isAlert ? "!border-[#e5484d] bg-[#fff7f7]" : ""}`}
              />
              {!readOnly && !value.trim() && (
                <button type="button" onClick={() => onChange(f.key, f.quick)} className={`${ui.quick} mt-1.5`}>
                  + {f.quick}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

const stage = CONSULTATION_STAGES[0];

const COMPLAINT_PHRASES = ["Control programado", "Dolor", "Curación", "Resultado de exámenes", "Certificado"];

/** Motivo de consulta y antecedentes, lado a lado. */
export default function StageIntake({ bootstrap, draft, readOnly, background, backgroundState, onSectionChange, onBackgroundChange, complaintPhrases, stageMeta }: Props) {
  const { appointment, history } = bootstrap;
  const allergiesValue = draft.sections.allergies ?? "";
  const medicationValue = draft.sections.currentMedication ?? "";

  // "Heredado" solo mientras el texto sea idéntico al de la consulta anterior:
  // en cuanto el profesional lo edita, pasa a ser un dato de hoy.
  const allergiesInherited = Boolean(history.carriedAllergies && allergiesValue === history.carriedAllergies);
  const medicationInherited = Boolean(history.carriedMedication && medicationValue === history.carriedMedication);
  const fromAgenda = Boolean(appointment.notes?.trim() && appointment.notes.trim() !== "[demo]");

  return (
    <StagePanel stage={stageMeta ?? stage} surface={false}>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className={ui.card}>
          <SectionField
            sectionKey="chiefComplaint"
            value={draft.sections.chiefComplaint ?? ""}
            readOnly={readOnly}
            quickPhrases={complaintPhrases ?? COMPLAINT_PHRASES}
            onChange={onSectionChange}
          />
          {fromAgenda && <p className={`${ui.help} mt-3`}>El motivo viene de lo que se anotó al agendar la cita.</p>}
        </section>

        {background ? (
          <BackgroundCard background={background} state={backgroundState} readOnly={readOnly} onChange={onBackgroundChange} />
        ) : (
          <section className={ui.card}>
            {(allergiesInherited || medicationInherited) && (
              <p className="mb-4 flex items-start gap-1.5 rounded-xl bg-[#fcefd6] px-3 py-2 text-[13px] text-[#8a5a0b]">
                <TriangleAlert size={14} className="mt-0.5 shrink-0" />
                Alergias y fármacos vienen de la última consulta que los registró. Confírmalos con el paciente.
              </p>
            )}
            <div className="grid gap-5">
              <SectionField sectionKey="allergies" value={allergiesValue} readOnly={readOnly} inherited={allergiesInherited} quickPhrases={["Sin alergias conocidas"]} onChange={onSectionChange} />
              <SectionField sectionKey="currentMedication" value={medicationValue} readOnly={readOnly} inherited={medicationInherited} quickPhrases={["Sin medicación habitual"]} onChange={onSectionChange} />
            </div>
          </section>
        )}
      </div>
    </StagePanel>
  );
}
