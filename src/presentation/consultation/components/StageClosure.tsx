"use client";

import { DateField } from "@/presentation/ui/DateField";
import { useEffect, useMemo, useState } from "react";
import { ArrowRightLeft, CalendarPlus, Check, ChevronDown, DoorOpen, FileText, Loader2, Lock, PenLine, Repeat, ShieldCheck, UserX } from "lucide-react";
import type { ConsultationAllergies, ConsultationBootstrap, ConsultationDraft, ConsultationPrescription, ConsultationSectionKey } from "@/domain/consultations/entities/Consultation";
import { attentionCopy } from "@/lib/clinical/attentionCopy";
import type { AttentionTypeDef } from "@/lib/clinical/attentionTypes";
import type { ClosureForm, FollowUpMode, SignProblem } from "../ConsultationViewModel";
import { CONSULTATION_STAGES, FOLLOW_UP_PRESETS, PLAN_FREQUENCY_PRESETS, type ConsultationStageKey } from "../consultation.constants";
import { closureSections, formatDate, fromDateTimeInputs, projectPlanSessions } from "../consultation.utils";
import { INDICATIONS_BY_SPECIALTY, REFERRAL_PRIORITIES, REFERRAL_TARGETS, SESSION_BASED, TECHNIQUES_BY_SPECIALTY } from "../closure.options";
import { ui } from "../consultation.ui";
import AttentionDocument from "./AttentionDocument";
import { AllergyMentions } from "./RxNotes";
import StageModule from "./StageModule";
import SectionField from "./SectionField";
import StagePanel from "./StagePanel";

type Props = {
  bootstrap: ConsultationBootstrap;
  attention: AttentionTypeDef | null;
  draft: ConsultationDraft;
  closure: ClosureForm;
  issued: ConsultationPrescription[];
  allergies: ConsultationAllergies;
  /** Valores imposibles: mientras haya uno no se puede firmar. */
  problems: SignProblem[];
  readOnly: boolean;
  closing: boolean;
  error: string | null;
  onSectionChange: (key: ConsultationSectionKey, value: string) => void;
  onUpdate: <K extends keyof ClosureForm>(key: K, value: ClosureForm[K]) => void;
  onBlockChange: (id: string, value: string) => void;
  onToggleList: (key: "planTechniques" | "referralTechniques", option: string) => void;
  onApplyPreset: (days: number) => void;
  onGoTo: (stage: ConsultationStageKey) => void;
  onFix: (problem: SignProblem) => void;
  onClose: (outcome: "COMPLETED" | "NO_SHOW") => void;
};

const stage = CONSULTATION_STAGES[5];

const NEXT_OPTIONS: Array<{ mode: FollowUpMode; label: string; caption: string; icon: typeof Repeat }> = [
  { mode: "none", label: "Alta", caption: "Sin próximo control", icon: DoorOpen },
  { mode: "single", label: "Un control", caption: "Vuelve en una fecha", icon: CalendarPlus },
  { mode: "plan", label: "Plan de sesiones", caption: "Serie de citas", icon: Repeat },
];

function Pill({ on, disabled, onClick, children }: { on: boolean; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className={ui.option(on)}>
      {on && <Check size={14} strokeWidth={2.6} />}
      {children}
    </button>
  );
}

function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <p className={`${ui.label} mb-1.5`}>{label}</p>
      {children}
    </div>
  );
}

function Frequency({ value, disabled, onChange }: { value: string; disabled: boolean; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {PLAN_FREQUENCY_PRESETS.map((preset) => (
        <Pill key={preset.days} on={value === String(preset.days)} disabled={disabled} onClick={() => onChange(String(preset.days))}>
          {preset.label}
        </Pill>
      ))}
    </div>
  );
}

/**
 * Último paso: a la izquierda lo que sigue (indicaciones, control o plan, derivación) y a la derecha la
 * firma, siempre a la vista, con el documento tal como se imprime. Sin cobros: eso lo ve recepción.
 */
export default function StageClosure({
  bootstrap,
  attention,
  draft,
  closure,
  issued,
  allergies,
  problems,
  readOnly,
  closing,
  error,
  onSectionChange,
  onUpdate,
  onBlockChange,
  onToggleList,
  onApplyPreset,
  onGoTo,
  onFix,
  onClose,
}: Props) {
  const [confirm, setConfirm] = useState<null | "sign" | "noshow">(null);
  const locked = readOnly || closing;
  const specialty = bootstrap.attention.specialty;
  const techniques = TECHNIQUES_BY_SPECIALTY[specialty];
  const referralKey = REFERRAL_TARGETS.find((target) => target.label === closure.referralTo)?.key;
  const isClassic = !attention || Boolean(attention.classicStages);

  // El documento muestra en vivo lo que se va a firmar. Al firmar, el servidor lo arma de nuevo con lo guardado.
  const copy = useMemo(() => {
    const { appointment, patient, previousFields } = bootstrap;
    return attentionCopy({
      clinicName: appointment.clinicName,
      startAt: appointment.startAt,
      doctor: { name: appointment.doctorName, specialty: appointment.doctorSpecialty, rut: appointment.doctorRut, signature: appointment.doctorSignatureUrl },
      patient: { fullName: patient.fullName, run: patient.run, age: patient.age, gender: patient.gender },
      attention,
      allergies: allergies.status === "unreadable" ? "No se pudieron leer en la ficha" : allergies.text,
      draft: { ...draft, sections: { ...draft.sections, ...closureSections(closure) } },
      previousFields,
      prescriptions: issued,
    });
  }, [bootstrap, attention, allergies, draft, closure, issued]);

  const planDates = useMemo(() => {
    if (closure.followUpMode !== "plan") return [];
    const start = fromDateTimeInputs(closure.followUpDate, closure.followUpTime);
    return start ? projectPlanSessions(start, Number(closure.planSessions), Number(closure.planFrequency)) : [];
  }, [closure]);

  // Si el cierre falla (por ejemplo, choque de agenda), se vuelve al botón para corregir y reintentar.
  useEffect(() => {
    if (error) setConfirm(null);
  }, [error]);

  const outcomeLine =
    closure.followUpMode === "plan"
      ? `Se agendan ${planDates.length} sesiones desde el ${planDates[0] ? formatDate(planDates[0]) : "—"}.`
      : closure.followUpMode === "single"
        ? `Se agenda el control del ${closure.followUpDate ? formatDate(`${closure.followUpDate}T12:00:00`) : "—"}.`
        : "Alta: no se agenda control.";

  return (
    <StagePanel stage={stage} surface={false}>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(380px,460px)]">
        {/* ------------------------------------------------------------ qué sigue */}
        <div className="min-w-0 space-y-4">
          {attention && <StageModule type={attention} bootstrap={bootstrap} draft={draft} readOnly={locked} placement="closure" single onBlockChange={onBlockChange} />}

          {!isClassic && (
            <section className={ui.card}>
              <SectionField
                sectionKey="indications"
                value={draft.sections.indications ?? ""}
                readOnly={locked}
                placeholder={INDICATIONS_BY_SPECIALTY[specialty].placeholder}
                quickPhrases={INDICATIONS_BY_SPECIALTY[specialty].phrases}
                onChange={onSectionChange}
              />
              <AllergyMentions text={draft.sections.indications} allergies={allergies.text} />
            </section>
          )}

          <section className={ui.card}>
            <h3 className={ui.cardTitle}>¿Qué sigue?</h3>
            <div className="mt-4 grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Qué sigue">
              {NEXT_OPTIONS.map((option) => {
                const on = closure.followUpMode === option.mode;
                return (
                  <button
                    key={option.mode}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={locked}
                    onClick={() => onUpdate("followUpMode", option.mode)}
                    className={`flex items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-colors ${
                      on ? "border-accent bg-accent-mist" : "border-[#c3ced6] bg-white hover:border-accent"
                    }`}
                  >
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${on ? "bg-accent text-on-accent" : "bg-[#e8edf1] text-[#34465a]"}`}>
                      <option.icon size={17} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[14px] font-semibold text-[#0d1b2a]">{option.label}</span>
                      <span className="block text-[12.5px] text-[#4a5c6d]">{option.caption}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {closure.followUpMode === "plan" && (
              <div className="animate-slide-down mt-5 grid gap-x-5 gap-y-5 sm:grid-cols-[120px_minmax(0,1fr)]">
                <Field label="Sesiones">
                  <input type="number" min={2} max={90} value={closure.planSessions} disabled={locked} onChange={(e) => onUpdate("planSessions", e.target.value)} className={ui.input} />
                </Field>
                <Field label="Frecuencia">
                  <Frequency value={closure.planFrequency} disabled={locked} onChange={(v) => onUpdate("planFrequency", v)} />
                </Field>
                <Field label="Objetivo" className="col-span-full">
                  <input type="text" value={closure.planObjective} disabled={locked} maxLength={140} placeholder="Ej: recuperar la flexión de rodilla y volver a trotar" onChange={(e) => onUpdate("planObjective", e.target.value)} className={ui.input} />
                </Field>
                <Field label="Técnicas y equipos" className="col-span-full">
                  <div className="flex flex-wrap gap-1.5">
                    {techniques.map((option) => (
                      <Pill key={option} on={closure.planTechniques.includes(option)} disabled={locked} onClick={() => onToggleList("planTechniques", option)}>
                        {option}
                      </Pill>
                    ))}
                  </div>
                </Field>
              </div>
            )}

            {closure.followUpMode === "single" && (
              <Field label="Vuelve en" className="animate-slide-down mt-5">
                <div className="flex flex-wrap gap-1.5">
                  {FOLLOW_UP_PRESETS.map((preset) => (
                    <Pill key={preset.days} on={false} disabled={locked} onClick={() => onApplyPreset(preset.days)}>
                      {preset.label}
                    </Pill>
                  ))}
                </div>
              </Field>
            )}

            {closure.followUpMode !== "none" && (
              <div className="animate-slide-down mt-5 grid gap-4 sm:grid-cols-3">
                <Field label={closure.followUpMode === "plan" ? "Primera sesión" : "Fecha"}>
                  <DateField value={closure.followUpDate} disabled={locked} onChange={(v) => onUpdate("followUpDate", v)} />
                </Field>
                <Field label="Hora">
                  <input type="time" value={closure.followUpTime} disabled={locked} onChange={(e) => onUpdate("followUpTime", e.target.value)} className={ui.input} />
                </Field>
                <Field label="Box">
                  <div className="relative">
                    <select value={closure.followUpBoxId} disabled={locked} onChange={(e) => onUpdate("followUpBoxId", e.target.value)} className={`${ui.input} appearance-none pr-9`}>
                      {bootstrap.catalog.boxes.map((box) => (
                        <option key={box.id} value={box.id}>
                          {box.name}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#4a5c6d]" />
                  </div>
                </Field>
              </div>
            )}

            {planDates.length > 0 && (
              <p className={`${ui.help} mt-3`}>
                Se agendan {planDates.length} citas: {planDates.slice(0, 4).map((d) => formatDate(d)).join(", ")}
                {planDates.length > 4 ? ` y ${planDates.length - 4} más` : ""}. Recepción solo tiene que confirmarlas.
              </p>
            )}
          </section>

          <section className={ui.card}>
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h3 className={`${ui.cardTitle} flex items-center gap-2`}>
                  <ArrowRightLeft size={16} className="text-accent-deep" /> Derivar a otro profesional
                </h3>
                {!closure.referralOn && <p className={ui.cardHint}>Por ejemplo a kinesiología, con las sesiones y los equipos que necesita.</p>}
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={closure.referralOn}
                aria-label="Derivar a otro profesional"
                disabled={locked}
                onClick={() => onUpdate("referralOn", !closure.referralOn)}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${closure.referralOn ? "bg-accent" : "bg-[#c3ced6]"}`}
              >
                <span className={`absolute left-0.5 h-6 w-6 rounded-full bg-white shadow-sm transition-transform ${closure.referralOn ? "translate-x-5" : ""}`} />
              </button>
            </div>
            {closure.referralOn && (
              <div className="animate-slide-down mt-5 grid gap-x-5 gap-y-5 sm:grid-cols-[120px_minmax(0,1fr)]">
                <Field label="A quién" className="col-span-full">
                  <div className="flex flex-wrap gap-1.5">
                    {REFERRAL_TARGETS.map((target) => (
                      <Pill key={target.key} on={closure.referralTo === target.label} disabled={locked} onClick={() => onUpdate("referralTo", target.label)}>
                        {target.label}
                      </Pill>
                    ))}
                  </div>
                </Field>
                <Field label="Motivo de la derivación" className="col-span-full">
                  <input type="text" value={closure.referralReason} disabled={locked} maxLength={200} placeholder="Ej: gonalgia derecha, rehabilitación de cuádriceps" onChange={(e) => onUpdate("referralReason", e.target.value)} className={ui.input} />
                </Field>
                {referralKey && SESSION_BASED.has(referralKey) && (
                  <>
                    <Field label="Sesiones">
                      <input type="number" min={0} max={90} placeholder="10" value={closure.referralSessions} disabled={locked} onChange={(e) => onUpdate("referralSessions", e.target.value)} className={ui.input} />
                    </Field>
                    <Field label="Frecuencia">
                      <Frequency value={closure.referralFrequency} disabled={locked} onChange={(v) => onUpdate("referralFrequency", v)} />
                    </Field>
                  </>
                )}
                {referralKey && (
                  <Field label="Técnicas y equipos que indicas" className="col-span-full">
                    <div className="flex flex-wrap gap-1.5">
                      {TECHNIQUES_BY_SPECIALTY[referralKey].map((option) => (
                        <Pill key={option} on={closure.referralTechniques.includes(option)} disabled={locked} onClick={() => onToggleList("referralTechniques", option)}>
                          {option}
                        </Pill>
                      ))}
                    </div>
                  </Field>
                )}
                <Field label="Prioridad" className="col-span-full">
                  <div className="flex flex-wrap gap-1.5">
                    {REFERRAL_PRIORITIES.map((p) => (
                      <Pill key={p.value} on={closure.referralPriority === p.value} disabled={locked} onClick={() => onUpdate("referralPriority", p.value)}>
                        {p.label}
                      </Pill>
                    ))}
                  </div>
                </Field>
              </div>
            )}
          </section>

          <details className="group rounded-[22px] border border-[#dce3e8] bg-[#ffffff] px-5 py-4 sm:px-6">
            <summary className="flex cursor-pointer list-none items-center gap-2 font-display text-[16px] font-bold text-[#0d1b2a]">
              <Lock size={15} className="text-[#4a5c6d]" /> Nota privada <span className="font-sans text-[13px] font-normal text-[#4a5c6d]">· no se imprime</span>
              <ChevronDown size={16} className="ml-auto text-[#4a5c6d] transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-4">
              <SectionField sectionKey="privateNote" value={draft.sections.privateNote ?? ""} readOnly={locked} onChange={onSectionChange} />
            </div>
          </details>
        </div>

        {/* ------------------------------------------------------- firma y documento */}
        <aside className="min-w-0 space-y-3 xl:sticky xl:top-[150px] xl:self-start">
          <div className="rounded-[22px] border border-accent/30 bg-[linear-gradient(150deg,#0f3d4a_0%,#0a2b38_45%,#071b2e_100%)] p-5 text-white">
            {error && <p className="animate-fade-in mb-3 rounded-xl bg-[#fde4e4] px-3.5 py-2.5 text-[13.5px] text-[#b91c1c]">{error}</p>}
            {confirm === "sign" ? (
              <div className="animate-slide-down space-y-3">
                <p className="text-[14px] leading-relaxed text-white/90">Al firmar, el documento queda cerrado y ya no se puede editar. {outcomeLine}</p>
                <div className="flex gap-2">
                  <button type="button" disabled={closing} onClick={() => setConfirm(null)} className="h-11 flex-1 rounded-full border border-white/25 px-4 text-[14px] font-semibold text-white hover:bg-white/10">
                    Volver
                  </button>
                  <button
                    type="button"
                    disabled={closing}
                    onClick={() => onClose("COMPLETED")}
                    className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-accent px-4 font-display text-[14px] font-semibold text-on-accent disabled:opacity-60"
                  >
                    {closing ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />} Sí, firmar
                  </button>
                </div>
              </div>
            ) : confirm === "noshow" ? (
              <div className="animate-slide-down space-y-3">
                <p className="text-[14px] text-white/90">La cita se cierra como ausencia, sin documento ni control.</p>
                <div className="flex gap-2">
                  <button type="button" disabled={closing} onClick={() => setConfirm(null)} className="h-11 flex-1 rounded-full border border-white/25 px-4 text-[14px] font-semibold text-white hover:bg-white/10">
                    Volver
                  </button>
                  <button type="button" disabled={closing} onClick={() => onClose("NO_SHOW")} className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-[#e5484d] px-4 text-[14px] font-semibold text-white disabled:opacity-60">
                    {closing ? <Loader2 size={16} className="animate-spin" /> : <UserX size={16} />} Cerrar como ausencia
                  </button>
                </div>
              </div>
            ) : (
              <>
                {problems.length > 0 ? (
                  <>
                    <p className="font-display text-[18px] font-bold tracking-[-0.3px]">{problems.length === 1 ? "Corrige un dato para firmar" : `Corrige ${problems.length} datos para firmar`}</p>
                    <ul className="mt-3 space-y-2">
                      {problems.map((p) => (
                        <li key={p.id} className="rounded-xl bg-white/10 px-3.5 py-2.5 text-[13.5px] leading-snug">
                          <p>
                            <b>{p.label}:</b> {p.problem}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {p.fix ? (
                              <button type="button" disabled={locked} onClick={() => onFix(p)} className="inline-flex min-h-9 items-center rounded-full bg-accent px-3.5 text-[13px] font-semibold text-on-accent disabled:opacity-60">
                                {p.fix.label}
                              </button>
                            ) : null}
                            {p.stage !== "closure" ? (
                              <button type="button" onClick={() => onGoTo(p.stage)} className="inline-flex min-h-9 items-center rounded-full border border-white/30 px-3.5 text-[13px] font-semibold text-white hover:bg-white/10">
                                {p.fix ? "Verlo" : "Corregir"}
                              </button>
                            ) : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <>
                    <p className="font-display text-[18px] font-bold tracking-[-0.3px]">Listo para firmar</p>
                    <p className="mt-1 text-[13.5px] text-white/75">{outcomeLine}{closure.referralOn && closure.referralTo ? ` Derivación a ${closure.referralTo}.` : ""}</p>
                  </>
                )}
                <button
                  type="button"
                  disabled={locked || problems.length > 0}
                  onClick={() => setConfirm("sign")}
                  className="mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent px-5 font-display text-[15px] font-semibold text-on-accent transition-transform hover:-translate-y-0.5 disabled:translate-y-0 disabled:opacity-50"
                >
                  <PenLine size={17} /> Firmar y cerrar
                </button>
                <button type="button" disabled={locked} onClick={() => setConfirm("noshow")} className="mt-2.5 w-full text-center text-[13px] font-medium text-white/70 underline-offset-4 hover:text-white hover:underline">
                  El paciente no vino
                </button>
              </>
            )}
          </div>

          <div className="min-w-0">
            <p className="mb-2 flex items-center gap-1.5 px-1 text-[13px] font-medium text-[#4a5c6d]">
              <FileText size={14} /> Así queda el documento
            </p>
            <div className="max-h-[calc(100vh-400px)] min-h-[260px] overflow-y-auto rounded-[22px]">
              <AttentionDocument copy={copy} signed={null} />
            </div>
          </div>
        </aside>
      </div>
    </StagePanel>
  );
}
