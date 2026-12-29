"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, Check, CloudUpload, DoorOpen, FileText, FolderOpen, Loader2, PenLine, Pill, Stethoscope, TriangleAlert, UserX, Video } from "lucide-react";
import type { ConsultationAllergies, ConsultationPatient } from "@/domain/consultations/entities/Consultation";
import { MoreMenu, useConfirm } from "@/presentation/ui";
import { btnClass } from "@/presentation/ui/zs";
import { genderName } from "@/lib/patients/gender";
import type { SaveState, VisitProps } from "../ConsultationViewModel";
import { formatTime, minutesBetween } from "../consultation.utils";
import { partsOf } from "./VisitNote";

const SAVE: Record<Exclude<SaveState, "idle">, { text: string; className: string; icon: typeof Check }> = {
  pending: { text: "Guardando…", className: "text-[#4a5c6d]", icon: CloudUpload },
  saving: { text: "Guardando…", className: "text-[#4a5c6d]", icon: Loader2 },
  saved: { text: "Guardado", className: "text-accent-deep", icon: Check },
  error: { text: "Sin guardar", className: "text-[#b91c1c]", icon: AlertCircle },
};
/** Con dos cosas guardándose a la vez (la nota y los antecedentes) se dice la que más importa. */
const worst = (a: SaveState, b: SaveState) => (["error", "saving", "pending", "saved", "idle"] as SaveState[]).find((s) => s === a || s === b)!;

export const initialsOf = (p: Pick<ConsultationPatient, "firstName" | "lastName">) => `${p.firstName.charAt(0)}${p.lastName.charAt(0)}`.toUpperCase();
export const aboutPatient = (p: ConsultationPatient) => [`RUN ${p.run}`, p.age !== null ? `${p.age} años` : null, genderName(p.gender) || null].filter(Boolean).join(" · ");

const TONES = { red: "bg-[#fde4e4] text-[#b91c1c]", amber: "bg-[#fcefd6] text-[#8a5a0b]", slate: "bg-[#e8edf1] text-[#34465a]" };

export function Chip({ tone, icon: Icon, title, className = "", children }: { tone: keyof typeof TONES; icon: typeof Pill; title?: string; className?: string; children: React.ReactNode }) {
  return (
    <span title={title} className={`inline-flex max-w-[min(300px,100%)] items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] font-medium ${TONES[tone]} ${className}`}>
      <Icon size={13} className="shrink-0" aria-hidden />
      <span className="truncate">{children}</span>
    </span>
  );
}

export function AllergyChip({ allergies }: { allergies: ConsultationAllergies }) {
  if (allergies.status === "recorded") return <Chip tone="red" icon={TriangleAlert} title={allergies.text}>Alergia: {allergies.text}</Chip>;
  if (allergies.status === "unreadable") return <Chip tone="red" icon={TriangleAlert} title="Pregúntale y avísale a administración.">No pudimos leer sus alergias</Chip>;
  if (allergies.status === "missing") return <Chip tone="amber" icon={TriangleAlert}>Falta preguntar por alergias</Chip>;
  return <Chip tone="slate" icon={Check}>Sin alergias conocidas</Chip>;
}

const meaningful = (value: string | undefined) => (value?.trim() && !/^sin /i.test(value.trim()) ? value.trim() : "");

/** Cuánto lleva la atención, sin segundos corriendo a la vista. */
function Minutes({ since }: { since: string }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const minutes = Math.floor((Date.now() - new Date(since).getTime()) / 60_000);
  // Una atención que quedó abierta de otro día no lleva la cuenta.
  if (minutes < 0 || minutes >= 240) return null;
  return <span className="tabular-nums" title={`Empezó a las ${formatTime(since)}`}>{minutes} min</span>;
}

type Props = VisitProps & { onReview: () => void; onChangeType: () => void; onSnapshot: () => void; onGoTo: (id: string) => void };

/** Siempre a la vista: a quién se atiende, sus alergias, si está guardado y «Firmar». */
export default function VisitHeader({ state, actions, readOnly, onReview, onChangeType, onSnapshot, onGoTo }: Props) {
  const router = useRouter();
  const confirm = useConfirm();
  const { bootstrap, attention, background, allergies, problems, visit } = state;
  const { patient, appointment } = bootstrap;
  const saving = worst(state.saveState, state.backgroundState);
  const save = saving === "idle" ? null : SAVE[saving];
  const diseases = meaningful(background.diseases);
  const medications = meaningful(background.medications);
  const parts = partsOf(attention);

  const leave = async () => {
    if (await actions.leave()) router.push("/agenda");
  };
  const noShow = async () => {
    if (await confirm({ title: `¿${patient.firstName} no vino?`, message: "La cita queda como «No vino» y esta atención se cierra sin documento.", confirmLabel: "No vino" })) await actions.noShow();
  };

  return (
    // El área de contenido tiene un margen arriba: el encabezado se pega al borde real y tapa lo que pasa por debajo.
    <header className="sticky -top-8 z-30 -mx-3 mb-4 px-3 pb-2 pt-3 max-sm:-top-5">
      {/* Va en su propia capa: en el encabezado movería los menús que se abren dentro. */}
      <div aria-hidden className="absolute inset-0 -z-10 backdrop-blur-xl [mask-image:linear-gradient(#000_80%,transparent)]" />
      <div className="rounded-[22px] border border-[#dce3e8] bg-[#ffffff] shadow-[0_8px_24px_-16px_rgba(13,27,42,0.25)]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:px-4">
          <Link href="/agenda" aria-label="Volver a la agenda" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[#4a5c6d] transition-colors hover:bg-[#e8edf1] hover:text-[#0d1b2a]">
            <ArrowLeft size={18} aria-hidden />
          </Link>
          <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent font-display text-[14px] font-bold text-on-accent max-sm:hidden">{initialsOf(patient)}</span>
          <div className="min-w-0 max-sm:flex-1">
            <h1 className="font-display text-[18px] font-bold leading-tight tracking-[-0.4px] text-[#0d1b2a] sm:truncate">{patient.fullName}</h1>
            <p className="text-[13px] tabular-nums text-[#4a5c6d] sm:truncate">{aboutPatient(patient)}</p>
          </div>
          <div className="flex min-w-0 flex-[1_1_200px] flex-wrap items-center gap-1.5 max-md:order-last max-md:basis-full">
            <AllergyChip allergies={allergies} />
            {/* En pantallas anchas ya están en la columna de antecedentes. */}
            {diseases ? <Chip tone="amber" icon={Stethoscope} title={diseases} className="xl:hidden">{diseases}</Chip> : null}
            {medications ? <Chip tone="amber" icon={Pill} title={medications} className="xl:hidden">{medications}</Chip> : null}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {appointment.videoLink && !readOnly ? (
              <a href={appointment.videoLink} target="_blank" rel="noopener noreferrer" className={btnClass("ghost", "sm")} aria-label="Entrar a la videollamada (se abre en otra pestaña)">
                <Video size={15} aria-hidden /> <span className="max-lg:hidden">Entrar a la videollamada</span><span className="lg:hidden max-sm:hidden">Entrar</span>
              </a>
            ) : null}
            <span className="flex items-center gap-2 text-[13px] text-[#4a5c6d]">
              {save ? (
                <span role="status" className={`inline-flex items-center gap-1 font-medium ${save.className} ${saving === "error" ? "" : "max-lg:hidden"}`}>
                  <save.icon size={14} className={saving === "saving" ? "animate-spin" : ""} aria-hidden /> {save.text}
                </span>
              ) : null}
              {visit ? <span className="max-lg:hidden"><Minutes since={visit.startedAt} /></span> : null}
            </span>
            <MoreMenu
              label="Más"
              items={[
                { label: "Resumen de su ficha", icon: FileText, onClick: onSnapshot },
                { label: "Abrir su ficha completa", icon: FolderOpen, href: `/pacientes/${patient.id}` },
                ...(readOnly
                  ? []
                  : [
                      { label: "No vino", description: "Cierra la cita sin documento", icon: UserX, onClick: () => void noShow() },
                      { label: "La abrí por error", description: "Vuelve a como estaba, si no escribiste nada", icon: DoorOpen, onClick: () => void leave() },
                    ]),
              ]}
            />
            {readOnly ? null : (
              // En celular va al final de la nota, para que el nombre se lea completo.
              <button type="button" onClick={onReview} className={btnClass("primary", "sm", "max-sm:hidden")}>
                <PenLine size={15} aria-hidden /> Firmar
                {problems.length ? <span className="ml-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#b91c1c] px-1 text-[12px] font-bold text-white" title="Hay datos por corregir">{problems.length}</span> : null}
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[#e8edf1] px-4 py-1.5 text-[13px] text-[#4a5c6d]">
          <span className="min-w-0">
            <b className="font-semibold text-[#0d1b2a]">{attention?.name ?? "Atención"}</b>
            {readOnly ? null : <button type="button" onClick={onChangeType} className="ml-1.5 min-h-8 font-semibold text-accent-deep hover:underline">Cambiar</button>}
          </span>
          <span className="tabular-nums max-sm:hidden">
            {formatTime(appointment.startAt)}, {minutesBetween(appointment.startAt, appointment.endAt)} min en {appointment.boxName}
          </span>
          {appointment.treatmentPlan ? <span className="max-md:hidden">{appointment.treatmentPlan.name}{appointment.treatmentPlan.sessionIndex ? `: sesión ${appointment.treatmentPlan.sessionIndex} de ${appointment.treatmentPlan.totalSessions}` : ""}</span> : appointment.service ? <span className="min-w-0 truncate">Viene a: <b className="font-semibold text-[#0d1b2a]">{appointment.service}</b></span> : null}
          {parts.length ? (
            <nav aria-label="Partes de la atención" className="flex min-w-0 gap-1 overflow-x-auto max-sm:basis-full sm:ml-auto">
              {parts.map((p) => <button key={p.id} type="button" onClick={() => onGoTo(p.id)} className="min-h-8 shrink-0 rounded-full px-2.5 font-medium text-[#1f3142] hover:bg-[#e8edf1]">{p.label}</button>)}
            </nav>
          ) : null}
        </div>
      </div>
    </header>
  );
}
