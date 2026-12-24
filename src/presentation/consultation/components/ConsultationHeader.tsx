"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, ArrowRight, Check, CloudUpload, History, Layers, Loader2, Pill, Stethoscope, Timer, TriangleAlert } from "lucide-react";
import type {
  ConsultationAllergies,
  ConsultationAppointment,
  ConsultationDraft,
  ConsultationHistory,
  ConsultationPatient,
  PatientBackgroundData,
} from "@/domain/consultations/entities/Consultation";
import type { AttentionTypeDef } from "@/lib/clinical/attentionTypes";
import { btnClass } from "@/presentation/ui/zs";
import type { SaveState } from "../ConsultationViewModel";
import type { ConsultationStageKey, ConsultationStageMeta } from "../consultation.constants";
import { formatDate, formatElapsed, formatTime, stageProgress } from "../consultation.utils";

const GENDER_LABEL: Record<string, string> = { female: "Femenino", male: "Masculino", other: "Otro", f: "Femenino", m: "Masculino" };

type Props = {
  patient: ConsultationPatient;
  appointment: ConsultationAppointment;
  startedAt: string | null;
  saveState: SaveState;
  isClosed: boolean;
  background?: PatientBackgroundData | null;
  /** De un solo lugar, igual que en la receta y en el documento. */
  allergies: ConsultationAllergies;
  /** Cuántos valores imposibles hay que corregir antes de firmar. */
  problems: number;
  history?: ConsultationHistory;
  /** Pasos de la atención: el encabezado los muestra y permite saltar entre ellos. */
  stages: ConsultationStageMeta[];
  current: ConsultationStageKey;
  currentIndex: number;
  type: AttentionTypeDef | null;
  draft: ConsultationDraft;
  recordsCount: number;
  onSelect: (stage: ConsultationStageKey) => void;
  onPrevious: () => void;
  onNext: () => void;
};

const SAVE_LABELS: Record<SaveState, { text: string; className: string }> = {
  idle: { text: "Sin cambios", className: "text-[#4a5c6d]" },
  pending: { text: "Cambios sin guardar", className: "text-[#8a5a0b]" },
  saving: { text: "Guardando…", className: "text-accent-deep" },
  saved: { text: "Guardado", className: "text-accent-deep" },
  error: { text: "No se pudo guardar", className: "text-[#b91c1c]" },
};

function SaveIcon({ state }: { state: SaveState }) {
  if (state === "saving") return <Loader2 size={14} className="animate-spin" />;
  if (state === "saved") return <Check size={14} strokeWidth={3} />;
  if (state === "error") return <AlertCircle size={14} />;
  return <CloudUpload size={14} />;
}

const meaningful = (value: string | null | undefined) => {
  const v = value?.trim() ?? "";
  return v && !/^sin /i.test(v) ? v : "";
};

function Chip({ tone, icon: Icon, title, children }: { tone: "red" | "amber" | "slate" | "teal"; icon: typeof Pill; title?: string; children: React.ReactNode }) {
  const tones = {
    red: "bg-[#fde4e4] text-[#b91c1c]",
    amber: "bg-[#fcefd6] text-[#8a5a0b]",
    slate: "bg-[#e8edf1] text-[#34465a]",
    teal: "bg-accent-soft text-accent-deep",
  };
  return (
    <span title={title} className={`inline-flex max-w-[min(320px,100%)] items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] font-medium ${tones[tone]}`}>
      <Icon size={13} className="shrink-0" />
      <span className="truncate">{children}</span>
    </span>
  );
}

/** Cronómetro de la atención. Se detiene cuando la consulta queda cerrada. */
function ElapsedTimer({ startedAt, frozen }: { startedAt: string; frozen: boolean }) {
  const [elapsed, setElapsed] = useState(() => Date.now() - new Date(startedAt).getTime());
  useEffect(() => {
    if (frozen) return;
    const tick = () => setElapsed(Date.now() - new Date(startedAt).getTime());
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [startedAt, frozen]);
  return (
    <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#e8edf1] px-3 text-[13px] font-semibold tabular-nums text-[#0d1b2a]" title={`Iniciada a las ${formatTime(startedAt)}`}>
      <Timer size={14} />
      {formatElapsed(elapsed)}
    </span>
  );
}

/**
 * Encabezado fijo de la atención: quién es el paciente, sus alertas, en qué paso vas y cómo avanzar.
 * Reemplaza la barra de pasos grande y los botones al final de la página.
 */
export default function ConsultationHeader({
  patient,
  appointment,
  startedAt,
  saveState,
  isClosed,
  background,
  allergies,
  problems,
  history,
  stages,
  current,
  currentIndex,
  type,
  draft,
  recordsCount,
  onSelect,
  onPrevious,
  onNext,
}: Props) {
  const save = SAVE_LABELS[saveState];
  const initials = `${patient.firstName.charAt(0)}${patient.lastName.charAt(0)}`.toUpperCase();
  const diseases = meaningful(background?.diseases);
  const medications = meaningful(background?.medications ?? history?.carriedMedication);
  // Atenciones previas que importan hoy: las del mismo profesional y, si se sabe, de la misma especialidad.
  // Solo en un seguimiento (control, sesión, cierre): en una primera vez no hay "lo de la última vez".
  const isFollowUp = type ? type.kind === "followup" || type.kind === "closure" || type.kind === "procedure" : false;
  const withMe = history?.timeline.filter((v) => v.doctorId === appointment.doctorId) ?? [];
  const sameLine = type ? withMe.filter((v) => !v.attentionTypeKey || v.attentionTypeKey.startsWith(`${type.specialty}.`)) : withMe;
  const last = isFollowUp ? sameLine[0] ?? withMe[0] ?? null : null;
  const othersCount = (history?.timeline.length ?? 0) - withMe.length;
  const plan = history?.plans.find((p) => p.status === "ACTIVE");
  const next = stages[currentIndex + 1];
  const isFirst = currentIndex === 0;
  // Los nombres de los pasos mandan. Si no caben junto a los botones, los botones se acortan o se van: cada paso se toca
  // directo y al final de la página siempre está «Siguiente».
  const long = stages.length > 4;
  const roomy = long ? "max-[1799px]:hidden" : "max-[1499px]:hidden";

  // En el celular no caben todos los pasos: se deja a la vista el actual.
  const stepsRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = stepsRef.current;
    const step = nav?.querySelector<HTMLElement>("[aria-current=step]");
    if (nav && step) nav.scrollLeft += step.getBoundingClientRect().left - nav.getBoundingClientRect().left - (nav.clientWidth - step.offsetWidth) / 2;
  }, [current]);

  return (
    // El área de contenido tiene padding arriba (32px, 20px en el celular): el encabezado se pega al borde real
    // y una franja del color del fondo tapa lo que pasa por debajo.
    <header className="sticky -top-8 z-30 -mx-3 mb-5 bg-[var(--zs-canvas,#f4f7f9)] px-3 pb-2 pt-3 max-sm:-top-5">
      <div className="rounded-[22px] border border-[#dce3e8] bg-[#ffffff] shadow-[0_8px_24px_-16px_rgba(13,27,42,0.25)]">
        {/* Paciente y alertas */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3 sm:px-5">
          <Link
            href="/agenda"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#4a5c6d] transition-colors hover:bg-[#e8edf1] hover:text-[#0d1b2a]"
            aria-label="Volver a mi agenda"
          >
            <ArrowLeft size={18} />
          </Link>
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent font-display text-[14px] font-bold text-on-accent max-sm:hidden">{initials}</div>
          <div className="min-w-0 max-w-[340px] shrink max-sm:max-w-none max-sm:flex-1">
            <h1 className="truncate font-display text-[19px] font-bold leading-tight tracking-[-0.4px] text-[#0d1b2a]">{patient.fullName}</h1>
            <p className="mt-0.5 flex flex-wrap gap-x-2 text-[13px] text-[#4a5c6d]">
              <span className="tabular-nums">RUN {patient.run}</span>
              {patient.age !== null && <span>· {patient.age} años</span>}
              {patient.gender && <span className="max-sm:hidden">· {GENDER_LABEL[patient.gender.toLowerCase()] ?? patient.gender}</span>}
              {patient.phone && (
                <a href={`tel:${patient.phone.replace(/\s+/g, "")}`} className="tabular-nums hover:text-accent-deep hover:underline max-sm:hidden">
                  · {patient.phone}
                </a>
              )}
              {history && (
                <span className="tabular-nums max-sm:hidden">
                  · {history.totalVisits} {history.totalVisits === 1 ? "atención" : "atenciones"}
                </span>
              )}
              <span className="max-sm:hidden">· {appointment.boxName}</span>
              <span className="tabular-nums max-sm:hidden">
                · {formatTime(appointment.startAt)}–{formatTime(appointment.endAt)}
              </span>
            </p>
          </div>
          {history && (
            <div className="flex min-w-0 flex-[1_1_240px] flex-wrap items-center gap-1.5 max-sm:order-last max-sm:basis-full max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[&>*]:shrink-0">
              {allergies.status === "recorded" ? (
                <Chip tone="red" icon={TriangleAlert} title={allergies.text}>Alergia: {allergies.text}</Chip>
              ) : allergies.status === "unreadable" ? (
                <Chip tone="red" icon={TriangleAlert} title="Pregúntale y avísale a administración.">No pudimos leer sus alergias</Chip>
              ) : allergies.status === "missing" ? (
                <Chip tone="amber" icon={TriangleAlert}>Falta preguntar por alergias</Chip>
              ) : (
                <Chip tone="slate" icon={Check}>Sin alergias conocidas</Chip>
              )}
              {diseases && <Chip tone="amber" icon={Stethoscope} title={diseases}>{diseases}</Chip>}
              {medications && <Chip tone="amber" icon={Pill} title={medications}>{medications}</Chip>}
              {last ? (
                <Chip tone="slate" icon={History} title={[last.chiefComplaint, last.diagnosis, last.indications].filter(Boolean).join(" · ")}>
                  Tu última atención {formatDate(last.startedAt)}: {last.diagnosis || last.chiefComplaint || "sin registro"}
                </Chip>
              ) : isFollowUp ? (
                <Chip tone="slate" icon={History}>Primer control contigo</Chip>
              ) : history && history.timeline.length === 0 ? (
                <Chip tone="slate" icon={History}>Primera atención en la clínica</Chip>
              ) : othersCount > 0 && withMe.length === 0 ? (
                <Chip tone="slate" icon={History}>Primera vez contigo · {othersCount} con otros profesionales</Chip>
              ) : null}
              {plan && <Chip tone="teal" icon={Layers}>{plan.name} · sesión {plan.completedSessions} de {plan.totalSessions}</Chip>}
            </div>
          )}
          <div className="ml-auto flex items-center gap-3">
            {problems > 0 && !isClosed ? (
              <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#b91c1c]">
                <AlertCircle size={14} />
                {problems === 1 ? "1 dato por corregir" : `${problems} datos por corregir`}
              </span>
            ) : (
              // En el celular se ahorra espacio, salvo que algo no se haya podido guardar: eso siempre se ve.
              <span className={`${saveState === "error" ? "inline-flex" : "hidden sm:inline-flex"} items-center gap-1.5 text-[13px] font-medium ${save.className}`}>
                <SaveIcon state={saveState} />
                {isClosed ? "Atención cerrada" : save.text}
              </span>
            )}
            {startedAt && <ElapsedTimer startedAt={startedAt} frozen={isClosed} />}
          </div>
        </div>

        {/* Pasos y navegación */}
        <div className="flex flex-wrap items-center gap-3 border-t border-[#e8edf1] px-3 py-2.5 sm:px-4">
          <nav ref={stepsRef} aria-label="Pasos de la atención" className="min-w-0 flex-1 overflow-x-auto">
            <ol className="flex min-w-max items-center gap-1">
              {stages.map((stage, index) => {
                const isCurrent = stage.key === current;
                const covered = stage.key === "records" ? recordsCount > 0 : stageProgress(stage.key, draft, type).isCovered;
                return (
                  <li key={stage.key} className="flex items-center gap-1">
                    {index > 0 && <span aria-hidden className={`h-px ${long ? "w-1.5" : "w-3"} min-[1500px]:w-4 ${index <= currentIndex ? "bg-accent" : "bg-[#dce3e8]"}`} />}
                    <button
                      type="button"
                      onClick={() => onSelect(stage.key)}
                      aria-current={isCurrent ? "step" : undefined}
                      className={`inline-flex h-9 items-center gap-2 rounded-full pl-1 pr-3.5 text-[13.5px] font-medium transition-colors ${
                        isCurrent ? "bg-[#0d1b2a] text-white" : "text-[#1f3142] hover:bg-[#e8edf1]"
                      }`}
                    >
                      <span
                        className={`grid h-7 w-7 place-items-center rounded-full text-[12.5px] font-semibold tabular-nums ${
                          isCurrent ? "bg-accent text-on-accent" : covered ? "bg-accent-soft text-accent-deep" : "border border-[#c3ced6] bg-white text-[#4a5c6d]"
                        }`}
                      >
                        {covered && !isCurrent ? <Check size={14} strokeWidth={3} /> : index + 1}
                      </span>
                      {stage.label}
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>
          <div className={`flex shrink-0 items-center gap-2 ${long ? "max-[1499px]:hidden" : "max-sm:hidden"}`}>
            {!isFirst && (
              <span className={roomy}>
                <button type="button" onClick={onPrevious} className={btnClass("quiet", "sm")} aria-label="Paso anterior">
                  <ArrowLeft size={15} /> Anterior
                </button>
              </span>
            )}
            {next && (
              <button type="button" onClick={onNext} className={btnClass("primary", "sm")}>
                <span className={roomy}>Siguiente:</span> {next.label} <ArrowRight size={15} />
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
