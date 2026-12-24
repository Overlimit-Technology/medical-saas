"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ClipboardList, FlaskConical, Lock, NotebookPen, Pill, Stethoscope } from "lucide-react";
import { CLINICAL_LOCKED_EVENT } from "@/data/consultations/ConsultationsRepository";
import { CLINICAL_UNLOCKED_EVENT } from "@/presentation/clinical/ClinicalLock";
import CareGate from "@/presentation/clinical/CareGate";
import { reservedText } from "@/lib/clinical/careReasons";
import { Badge, Button, SidePanel } from "@/presentation/ui";
import type { ClinicalSnapshot as Snapshot, SnapshotVisit } from "@/lib/clinical/clinicalSnapshot";

type Data = { snapshot: Snapshot; visits: SnapshotVisit[] };
type Detail = { kind: "visit"; visit: SnapshotVisit } | { kind: "exam"; examId: string };

const day = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "medium" }).format(new Date(iso));

function Section({ icon: Icon, title, children, empty }: { icon: typeof Pill; title: string; children: React.ReactNode; empty: boolean }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
        <Icon className="h-4 w-4 text-ink-3" aria-hidden /> {title}
      </h3>
      {empty ? <p className="text-sm text-ink-3">Sin registros.</p> : children}
    </section>
  );
}

const rowClass = "flex w-full items-start justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

/**
 * IA05 · Resumen clínico de un vistazo (sin IA): alergias y alertas destacadas, diagnósticos, medicamentos, últimos
 * exámenes, tratamientos en curso y la última evolución. Cada dato abre su registro aquí mismo. Pide el PIN y queda
 * en el registro de accesos (lo hace la ruta).
 */
export function ClinicalSnapshotPanel({ patientId, name, open, onClose }: { patientId: string; name?: string; open: boolean; onClose: () => void }) {
  return (
    <SidePanel open={open} onClose={onClose} width={680} title="Resumen clínico" description="Lo importante de la ficha de un vistazo. Toca un dato para ver su registro.">
      <CareGate patientId={patientId} name={name} what="su resumen">
        <SnapshotBody patientId={patientId} open={open} />
      </CareGate>
    </SidePanel>
  );
}

function SnapshotBody({ patientId, open }: { patientId: string; open: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch(`/api/patients/${patientId}/clinical-summary`, { cache: "no-store" }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (res?.status === 423) {
      window.dispatchEvent(new CustomEvent(CLINICAL_LOCKED_EVENT, { detail: { code: json?.code } }));
      return setError(json?.error ?? "Ingresa tu PIN para ver el resumen.");
    }
    if (!res?.ok || !json?.ok) return setError(json?.error ?? "No se pudo cargar el resumen.");
    setData({ snapshot: json.snapshot, visits: json.item.visits });
  }, [patientId]);

  useEffect(() => {
    if (!open) return;
    void load();
    const onUnlock = () => void load();
    window.addEventListener(CLINICAL_UNLOCKED_EVENT, onUnlock);
    return () => window.removeEventListener(CLINICAL_UNLOCKED_EVENT, onUnlock);
  }, [open, load]);

  const visitById = (id: string) => data?.visits.find((v) => v.id === id) ?? null;
  const openVisit = (id: string) => {
    const v = visitById(id);
    if (v) setDetail({ kind: "visit", visit: v });
  };
  const s = data?.snapshot;

  return (
    <>
      {error ? (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-sm text-danger">{error}</p>
          <Button size="sm" variant="secondary" onClick={() => void load()}>Reintentar</Button>
        </div>
      ) : !s ? (
        <p className="text-sm text-ink-3">Cargando resumen…</p>
      ) : s.empty ? (
        <p className="text-sm text-ink-3">Este paciente todavía no tiene datos clínicos registrados.</p>
      ) : (
        <div className="flex flex-col gap-5">
          {s.alerts.length ? (
            <section aria-label="Alergias y alertas" className="flex flex-col gap-1.5 rounded-xl border border-danger/30 bg-danger-soft p-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-danger">
                <AlertTriangle className="h-4 w-4" aria-hidden /> Alergias y alertas
              </h3>
              <ul className="flex flex-wrap gap-1.5">
                {s.alerts.map((a, i) => (
                  <li key={i}>
                    {a.examId ? (
                      <button type="button" onClick={() => setDetail({ kind: "exam", examId: a.examId! })} className="rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-danger hover:underline">
                        {a.text}
                      </button>
                    ) : (
                      <span className="inline-block rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-danger">
                        {a.kind === "allergy" ? "Alergia: " : ""}
                        {a.text}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <Section icon={Stethoscope} title="Diagnósticos" empty={!s.diagnoses.length}>
            <ul className="flex flex-col">
              {s.diagnoses.map((d) => (
                <li key={d.visitId + d.text}>
                  <button type="button" className={rowClass} onClick={() => openVisit(d.visitId)}>
                    <span className="text-ink">{d.text}</span>
                    <span className="shrink-0 text-xs text-ink-3">
                      {day(d.date)}
                      {d.times > 1 ? ` · ${d.times} veces` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Section>

          <Section icon={Pill} title="Medicamentos" empty={!s.medications.length}>
            <ul className="flex flex-col">
              {s.medications.map((m, i) => (
                <li key={i}>
                  {m.visitId ? (
                    <button type="button" className={rowClass} onClick={() => openVisit(m.visitId!)}>
                      <span className="text-ink">{m.text}</span>
                      <span className="shrink-0 text-xs text-ink-3">Receta del {day(m.date!)}</span>
                    </button>
                  ) : (
                    <div className={rowClass.replace("hover:bg-surface-2", "")}>
                      <span className="text-ink">{m.text}</span>
                      <span className="shrink-0 text-xs text-ink-3">Antecedentes</span>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Section>

          <Section icon={FlaskConical} title="Últimos exámenes" empty={!s.exams.length}>
            <ul className="flex flex-col">
              {s.exams.map((e) => (
                <li key={e.id}>
                  <button type="button" className={rowClass} onClick={() => setDetail({ kind: "exam", examId: e.id })}>
                    <span className="text-ink">
                      N.º {e.number} · {e.items.join(", ")}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {e.outOfRange ? <Badge tone="danger">Fuera de rango</Badge> : null}
                      <Badge tone={e.status === "REVIEWED" ? "success" : e.status === "RESULT_RECEIVED" ? "warning" : "neutral"}>{e.partial ? "Parcial" : e.statusLabel}</Badge>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Section>

          <Section icon={ClipboardList} title="Tratamientos en curso" empty={!s.treatments.length}>
            <ul className="flex flex-col gap-1 px-3 text-sm">
              {s.treatments.map((t, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span className="text-ink">{t.name}</span>
                  <span className="text-xs text-ink-3">
                    {t.done} de {t.total} sesiones
                  </span>
                </li>
              ))}
            </ul>
          </Section>

          <Section icon={NotebookPen} title="Última evolución" empty={!s.lastEvolution}>
            {s.lastEvolution ? (
              <button type="button" className={`${rowClass} flex-col`} onClick={() => openVisit(s.lastEvolution!.visitId)}>
                <span className="text-xs text-ink-3">
                  {day(s.lastEvolution.date)} · {s.lastEvolution.attention} · {s.lastEvolution.professional}
                </span>
                <span className="line-clamp-4 whitespace-pre-wrap text-ink">{s.lastEvolution.text}</span>
              </button>
            ) : null}
          </Section>
          {s.reserved ? (
            <p className="flex items-start gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm text-ink-2">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden />
              <span>
                {s.reserved.count === 1 ? "Hay una nota reservada" : `Hay ${s.reserved.count} notas reservadas`} de {s.reserved.area}. {s.reserved.count === 1 ? "La lee" : "Las lee"} quien atiende a la persona en salud mental.
              </span>
            </p>
          ) : null}
          {s.visitsCount > 60 ? <p className="text-xs text-ink-3">Se revisaron las 60 atenciones más recientes de {s.visitsCount}.</p> : null}
        </div>
      )}

      <SidePanel
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        width={620}
        title={detail?.kind === "visit" ? `Atención del ${day(detail.visit.date)}` : "Orden de examen"}
        description={detail?.kind === "visit" ? `${detail.visit.attention} · ${detail.visit.professional}` : undefined}
      >
        {detail?.kind === "visit" && detail.visit.reserved ? <p className="mb-3 text-sm text-ink-3">{reservedText(detail.visit.reserved)}</p> : null}
        {detail?.kind === "visit" ? (
          <dl className="flex flex-col gap-3 text-sm">
            {(
              [
                ["Motivo de consulta", detail.visit.chiefComplaint],
                ["Diagnóstico", detail.visit.diagnosis],
                ["Evolución", detail.visit.evolution],
                ["Receta", detail.visit.prescription],
                ["Indicaciones", detail.visit.indications],
                ["Plan", detail.visit.carePlan],
                ["Derivación", detail.visit.referral],
              ] as const
            )
              .filter(([, v]) => v)
              .map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs font-medium text-ink-3">{label}</dt>
                  <dd className="whitespace-pre-wrap text-ink">{value}</dd>
                </div>
              ))}
          </dl>
        ) : detail?.kind === "exam" ? (
          <ExamDetail patientId={patientId} examId={detail.examId} />
        ) : null}
      </SidePanel>
    </>
  );
}

type ExamView = { id: string; number: number; statusLabel: string; items: { name: string }[]; results: { values: { name: string; value: string; unit: string | null; range: string | null; flag: string | null }[]; notes: string | null; createdAt: string }[]; reviewNote: string | null };

function ExamDetail({ patientId, examId }: { patientId: string; examId: string }) {
  const [order, setOrder] = useState<ExamView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void fetch(`/api/patients/${patientId}/exam-orders`, { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => {
        const found = json?.ok ? (json.items as ExamView[]).find((o) => o.id === examId) : null;
        if (found) setOrder(found);
        else setError(json?.error ?? "No se encontró la orden.");
      })
      .catch(() => setError("No se pudo cargar la orden."));
  }, [patientId, examId]);
  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!order) return <p className="text-sm text-ink-3">Cargando…</p>;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="text-ink">
        N.º {order.number} · {order.statusLabel}
      </p>
      <p className="text-ink-2">{order.items.map((i) => i.name).join(" · ")}</p>
      {order.results.map((r, i) => (
        <div key={i} className="rounded-lg bg-surface-2 px-3 py-2">
          <p className="text-xs text-ink-3">Resultado del {day(r.createdAt)}</p>
          {r.values.map((v, k) => (
            <p key={k} className={v.flag ? "font-semibold text-danger" : "text-ink"}>
              {v.name}: {v.value} {v.unit ?? ""} {v.range ? `(rango ${v.range})` : ""}
            </p>
          ))}
          {r.notes ? <p className="mt-1 whitespace-pre-wrap text-ink-2">{r.notes}</p> : null}
        </div>
      ))}
      {order.reviewNote ? <p className="text-ink-2">Nota de revisión: {order.reviewNote}</p> : null}
      <p className="text-xs text-ink-3">El PDF de la orden y de los resultados está en Ficha › Documentos › Exámenes.</p>
    </div>
  );
}

/** Botón «Resumen clínico» que abre el panel. */
export default function ClinicalSnapshotButton({ patientId, name, size = "sm", variant = "secondary" }: { patientId: string; name?: string; size?: "sm" | "md"; variant?: "secondary" | "ghost" | "soft" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size={size} variant={variant} icon={Stethoscope} onClick={() => setOpen(true)}>
        Resumen clínico
      </Button>
      <ClinicalSnapshotPanel patientId={patientId} name={name} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
