"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, FileText, Lock } from "lucide-react";
import { announceLock } from "@/data/consultations/ConsultationsRepository";
import type { ConsultationBootstrap } from "@/domain/consultations/entities/Consultation";
import type { AttentionCopy } from "@/lib/clinical/attentionCopy";
import { reservedText } from "@/lib/clinical/careReasons";
import { CLINICAL_UNLOCKED_EVENT } from "@/presentation/clinical/ClinicalLock";
import { ErrorState, SidePanel, Skeleton } from "@/presentation/ui";
import type { BackgroundKey, VisitProps } from "../ConsultationViewModel";
import { chileDateString, readableDay } from "@/lib/chileTime";
import { formatTime, vitalRows } from "../consultation.utils";
import { ui } from "../consultation.ui";
import AttentionDocument, { type Correction } from "./AttentionDocument";
import { GrowArea } from "./SectionField";

const day = (iso: string) => readableDay(chileDateString(new Date(iso)));

const BACKGROUND: Array<{ key: BackgroundKey; label: string; none: string; placeholder: string }> = [
  { key: "allergies", label: "Alergias", none: "Sin alergias conocidas", placeholder: "Penicilina, látex…" },
  { key: "diseases", label: "Enfermedades", none: "Sin enfermedades crónicas", placeholder: "Hipertensión, diabetes…" },
  { key: "medications", label: "Medicamentos que toma", none: "Sin medicación habitual", placeholder: "Losartán 50 mg cada 24 h…" },
  { key: "surgeries", label: "Cirugías", none: "Sin cirugías", placeholder: "Apendicectomía 2015…" },
  { key: "contraindications", label: "Contraindicaciones", none: "Sin contraindicaciones", placeholder: "Marcapasos, embarazo…" },
];

const card = "min-w-0 rounded-[22px] border border-[#dce3e8] bg-[#ffffff] p-4 shadow-[0_1px_2px_rgba(13,27,42,0.05)]";
const title = "font-display text-[15px] font-bold tracking-[-0.2px] text-[#0d1b2a]";
const VISITS_SHOWN = 4;

/** Quién es y qué trae: alergias y antecedentes que se corrigen ahí mismo, y lo que pasó en las visitas anteriores. */
export default function PatientSide({ state, actions, readOnly }: VisitProps) {
  const { bootstrap, background, allergies } = state;
  const { history } = bootstrap;
  const inherited = !background.updatedAt && BACKGROUND.some((f) => background[f.key]?.trim());
  const measured = vitalRows(Object.fromEntries(Object.entries(history.lastVitals).map(([key, r]) => [key, r?.value])));
  const plan = history.plans.find((p) => p.status === "ACTIVE");

  return (
    <div className="flex flex-col gap-3">
      <section aria-labelledby="side-background" className={card}>
        <h2 id="side-background" className={title}>Antecedentes</h2>
        {inherited ? (
          <div className="mt-1.5 rounded-lg bg-[#fdf3dc] px-2.5 py-2 text-[12.5px] leading-snug text-[#7a4e08]">
            Vienen de la última consulta. Pregúntale si siguen igual.
            {readOnly ? null : (
              <button type="button" onClick={actions.confirmBackground} className="mt-1.5 flex min-h-8 items-center gap-1 rounded-full border border-[#e8a020]/60 bg-[#ffffff] px-3 text-[12.5px] font-semibold text-[#7a4e08] hover:bg-[#fff9ec]">
                <Check size={14} aria-hidden /> Siguen igual
              </button>
            )}
          </div>
        ) : null}
        <div className="mt-2.5 flex flex-col gap-3">
          {BACKGROUND.map((f) => {
            const value = background[f.key] ?? "";
            const alert = f.key === "allergies" ? allergies.status === "recorded" || allergies.status === "unreadable" : f.key === "contraindications" && Boolean(value.trim()) && !/^sin /i.test(value);
            return (
              <div key={f.key} className="min-w-0">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor={`bg-${f.key}`} className={`text-[13px] font-medium ${alert ? "text-[#b91c1c]" : "text-[#34465a]"}`}>{f.label}</label>
                  {!value.trim() && !readOnly ? (
                    <button type="button" onClick={() => actions.setBackgroundField(f.key, f.none)} aria-label={f.none} className="shrink-0 rounded-full px-2 py-0.5 text-[12.5px] font-semibold text-accent-deep hover:bg-accent-mist">
                      No tiene
                    </button>
                  ) : null}
                </div>
                <GrowArea
                  id={`bg-${f.key}`}
                  rows={1}
                  value={value}
                  disabled={readOnly}
                  maxLength={4000}
                  placeholder={f.key === "allergies" && allergies.status === "unreadable" ? "No pudimos leerlas: pregúntale" : f.placeholder}
                  onChange={(e) => actions.setBackgroundField(f.key, e.target.value)}
                  className={`mt-1 w-full resize-none rounded-lg border px-2.5 py-1.5 text-[14px] leading-snug text-[#0d1b2a] transition-colors placeholder:text-[#64768a] focus:border-accent focus:bg-white focus:outline-none focus:ring-[3px] focus:ring-accent/20 ${
                    alert ? "border-[#e5484d]/50 bg-[#fde4e4]" : "border-[#dce3e8] bg-[#f4f7f9] hover:border-[#8c9aa8]"
                  }`}
                />
              </div>
            );
          })}
        </div>
      </section>

      <PreviousVisits timeline={history.timeline} total={history.totalVisits} patientId={bootstrap.patient.id} />

      {measured.length ? (
        <section aria-labelledby="side-measures" className={card}>
          <h2 id="side-measures" className={title}>Últimas medidas</h2>
          <dl className="mt-2 flex flex-col gap-1 text-[13.5px]">
            {measured.map((v) => (
              <div key={v.key} className="flex items-baseline justify-between gap-2">
                <dt className="min-w-0 truncate text-[#4a5c6d]">{v.name}</dt>
                <dd className="shrink-0 font-semibold tabular-nums text-[#0d1b2a]" title={day(history.lastVitals[v.key]!.effectiveAt)}>{v.text}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {plan || history.upcomingAppointments.length ? (
        <section aria-labelledby="side-next" className={card}>
          <h2 id="side-next" className={title}>Lo que tiene agendado</h2>
          {plan ? <p className="mt-2 text-[13.5px] text-[#0d1b2a]">{plan.name}: sesión {Math.min(plan.completedSessions + 1, plan.totalSessions)} de {plan.totalSessions}</p> : null}
          <ul className="mt-2 flex flex-col gap-1.5 text-[13.5px]">
            {history.upcomingAppointments.slice(0, 4).map((a) => (
              <li key={a.id} className="leading-snug text-[#0d1b2a]">
                {`${day(a.startAt)}, ${formatTime(a.startAt)}`}
                <span className="block text-[12.5px] text-[#4a5c6d]">{a.doctorName}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

type Visit = ConsultationBootstrap["history"]["timeline"][number];

/** Las visitas anteriores se abren ahí mismo, sin salir de la consulta. */
function PreviousVisits({ timeline, total, patientId }: { timeline: Visit[]; total: number; patientId: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const shown = all ? timeline : timeline.slice(0, VISITS_SHOWN);
  return (
    <section aria-labelledby="side-visits" className={card}>
      <h2 id="side-visits" className={title}>Visitas anteriores</h2>
      {timeline.length ? (
        <ul className="-mx-2 mt-1.5 flex flex-col">
          {shown.map((v) => {
            const lines = [
              ["Motivo", v.chiefComplaint],
              ["Diagnóstico", v.diagnosis],
              ["Indicaciones", v.indications],
            ].filter((l): l is [string, string] => Boolean(l[1]?.trim()));
            const isOpen = open === v.id;
            return (
              <li key={v.id}>
                <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : v.id)} className="flex w-full items-start gap-2 rounded-xl px-2 py-2 text-left transition-colors hover:bg-[#f4f7f9]">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13.5px] font-medium text-[#0d1b2a]">{day(v.startedAt)}</span>
                    <span className="block truncate text-[12.5px] text-[#4a5c6d]">{v.doctorName}</span>
                    {!isOpen && lines.length ? <span className="block truncate text-[13px] text-[#34465a]">{v.diagnosis || v.chiefComplaint}</span> : null}
                  </span>
                  {v.reserved ? <Lock size={14} className="mt-1 shrink-0 text-[#4a5c6d]" aria-label="Nota reservada" /> : <ChevronDown size={16} className={`mt-0.5 shrink-0 text-[#4a5c6d] transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden />}
                </button>
                {isOpen ? (
                  <div className="mx-2 mb-2 rounded-xl bg-[#f4f7f9] px-3 py-2.5 text-[13.5px] leading-snug text-[#0d1b2a]">
                    {v.reserved ? <p>{reservedText(v.reserved)}</p> : null}
                    {v.attentionName ? <p className="text-[12.5px] text-[#4a5c6d]">{v.attentionName}</p> : null}
                    {lines.map(([name, text]) => (
                      <p key={name} className="mt-1 whitespace-pre-line"><b className="font-semibold">{name}:</b> {text}</p>
                    ))}
                    {!v.reserved && !lines.length ? <p>No quedó nada escrito en el resumen.</p> : null}
                    {v.signed && !v.reserved ? (
                      <button type="button" onClick={() => setReading(v.id)} className="mt-2 inline-flex min-h-8 items-center gap-1.5 rounded-full text-[13px] font-semibold text-accent-deep hover:underline">
                        <FileText size={14} aria-hidden /> Ver completa
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-1.5 text-[13.5px] text-[#4a5c6d]">Es su primera atención en la clínica.</p>
      )}
      {timeline.length > VISITS_SHOWN && !all ? (
        <button type="button" onClick={() => setAll(true)} className={`${ui.soft} mt-1`}>Ver más</button>
      ) : total > timeline.length ? (
        // Aquí van las últimas; las más antiguas están en su ficha.
        <Link href={`/pacientes/${patientId}`} className={`${ui.soft} mt-1`}>Ver todas en su ficha</Link>
      ) : null}
      <VisitDocument id={reading} onClose={() => setReading(null)} />
    </section>
  );
}

type Read = { document: AttentionCopy | null; signed: { at: string; folio: string }; corrections: Correction[] };

/** El documento firmado de otra visita, al lado de la nota que se está escribiendo. */
function VisitDocument({ id, onClose }: { id: string | null; onClose: () => void }) {
  const [item, setItem] = useState<Read | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setItem(null);
    setError(null);
    const res = await fetch(`/api/clinical-visits/${id}/document`, { cache: "no-store" }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (res?.status === 423) return announceLock(423, json?.code);
    if (res?.ok && json?.ok) return setItem(json.item);
    setError(json?.error ?? "Revisa tu conexión y prueba de nuevo.");
  }, [id]);

  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener(CLINICAL_UNLOCKED_EVENT, again);
    return () => window.removeEventListener(CLINICAL_UNLOCKED_EVENT, again);
  }, [load]);

  return (
    <SidePanel open={Boolean(id)} onClose={onClose} width={720} title="Atención anterior">
      {error ? (
        <ErrorState title="No pudimos abrirla" description={error} onRetry={() => void load()} />
      ) : !item ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : item.document ? (
        <AttentionDocument copy={item.document} signed={item.signed} corrections={item.corrections} />
      ) : (
        <p className="text-sm text-ink-2">No vino a esta cita, así que no tiene documento.</p>
      )}
    </SidePanel>
  );
}
