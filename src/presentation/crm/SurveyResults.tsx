"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Frown, Laugh, Meh, MessageCircleHeart, Smile, SmilePlus } from "lucide-react";
import { Badge, Chip, useToast } from "@/presentation/ui";
import { SCORE_LABELS, type SurveyStats } from "@/lib/surveys";

export type SurveyResultsData = {
  days: number;
  enabled: boolean;
  stats: SurveyStats;
  professionals: ({ id: string; name: string } & SurveyStats)[] | null;
  comments: { id: string; score: number; comment: string | null; respondedAt: string; patient: string; doctor: string }[] | null;
};

const FACES = [Frown, Meh, Smile, SmilePlus, Laugh];
const PERIODS = [30, 90, 365];
const dateLabel = (iso: string) => new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", timeZone: "America/Santiago" }).format(new Date(iso));
const periodLabel = (d: number) => (d === 365 ? "12 meses" : `${d} días`);

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl bg-surface-2 p-4">
      <p className="text-xs text-ink-3">{label}</p>
      <p className="mt-1 font-display text-2xl font-semibold text-ink">{value}</p>
      {hint ? <p className="text-xs text-ink-3">{hint}</p> : null}
    </div>
  );
}

/** Encuesta de satisfacción en Reputación: interruptor (Administrador), cifras, notas por profesional y comentarios. */
export default function SurveyResults({ data, canEdit, toggleAction }: {
  data: SurveyResultsData;
  canEdit: boolean;
  toggleAction: (enabled: boolean) => Promise<void>;
}) {
  const router = useRouter();
  const toast = useToast();
  const [enabled, setEnabled] = useState(data.enabled);
  const [saving, setSaving] = useState(false);
  const { stats } = data;
  const maxBar = Math.max(1, ...stats.distribution);

  const toggle = async () => {
    const next = !enabled;
    setSaving(true);
    setEnabled(next);
    try {
      await toggleAction(next);
      toast({ tone: "success", message: next ? "La encuesta quedó encendida." : "La encuesta quedó apagada. Los enlaces que ya se enviaron dejan de funcionar." });
      router.refresh();
    } catch {
      setEnabled(!next);
      toast({ tone: "error", message: "No se pudo guardar. Inténtalo de nuevo." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mx-auto max-w-3xl space-y-5 px-4 pb-8 sm:px-6" aria-labelledby="survey-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="survey-title" className="flex items-center gap-2 font-semibold">
            <MessageCircleHeart className="h-5 w-5 text-accent-strong" aria-hidden /> Encuesta de satisfacción
          </h2>
          <p className="text-sm text-ink-2">
            Después de cada atención, el paciente recibe dos preguntas: una nota de 1 a 5 y un comentario. Sale sola por WhatsApp si la sede lo tiene conectado (y Meta aprobó la plantilla), si no por correo. No le llega a quien apagó las encuestas. Desde la cita atendida en la Agenda también se puede copiar el enlace.
          </p>
        </div>
        {canEdit ? (
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            disabled={saving}
            onClick={toggle}
            className="inline-flex min-h-11 items-center gap-3 rounded-full border border-line px-4 text-sm text-ink transition hover:border-accent disabled:opacity-60"
          >
            <span className={`relative h-6 w-10 rounded-full transition-colors ${enabled ? "bg-accent" : "bg-line"}`}>
              <span className={`absolute top-1 h-4 w-4 rounded-full bg-surface shadow transition-transform duration-200 ${enabled ? "translate-x-5" : "translate-x-1"}`} />
            </span>
            {enabled ? "Encendida" : "Apagada"}
          </button>
        ) : (
          <Badge tone={enabled ? "success" : "neutral"}>{enabled ? "Encendida" : "Apagada"}</Badge>
        )}
      </div>

      <div className="flex flex-wrap gap-2" aria-label="Período">
        {PERIODS.map((d) => (
          <Chip key={d} label={`Últimos ${periodLabel(d)}`} selected={data.days === d} onClick={() => router.push(`/crm/reputacion?dias=${d}`, { scroll: false })} />
        ))}
      </div>

      {stats.sent === 0 ? (
        <p className="rounded-2xl border border-dashed border-line p-5 text-sm text-ink-2">
          Todavía no se ha enviado ninguna encuesta en este período.{" "}
          {enabled ? "Se mandan solas el día de la atención, o ábrela desde una cita atendida en la Agenda con «Pedir su opinión»." : "Enciéndela para empezar a recibir opiniones."}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Nota promedio" value={stats.average === null ? "—" : `${stats.average.toLocaleString("es-CL")} / 5`} />
            <Stat label="Satisfechos" value={stats.satisfiedRate === null ? "—" : `${stats.satisfiedRate}%`} hint="Nota 4 o 5" />
            <Stat label="Respuestas" value={String(stats.responded)} hint={`de ${stats.sent} enviadas`} />
            <Stat label="Tasa de respuesta" value={`${stats.responseRate}%`} />
          </div>

          {stats.responded > 0 ? (
            <ul className="space-y-2" aria-label="Respuestas por nota">
              {[5, 4, 3, 2, 1].map((n) => {
                const Face = FACES[n - 1];
                const count = stats.distribution[n - 1];
                return (
                  <li key={n} className="flex items-center gap-3 text-sm">
                    <Face className="h-5 w-5 shrink-0 text-ink-3" aria-hidden />
                    <span className="w-20 shrink-0 text-ink-2">{SCORE_LABELS[n]}</span>
                    <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${(count / maxBar) * 100}%` }} /></div>
                    <span className="w-8 shrink-0 text-right tabular-nums text-ink">{count}</span>
                  </li>
                );
              })}
            </ul>
          ) : null}

          {data.professionals && data.professionals.length > 0 ? (
            <div>
              <h3 className="mb-2 text-sm font-semibold">Por profesional</h3>
              <ul className="divide-y divide-line rounded-2xl border border-line">
                {data.professionals.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                    <span className="min-w-0 truncate text-ink">{p.name}</span>
                    <span className="shrink-0 text-ink-2">
                      <strong className="text-ink">{p.average?.toLocaleString("es-CL")}</strong> / 5 · {p.responded} {p.responded === 1 ? "respuesta" : "respuestas"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {data.comments ? (
            <div>
              <h3 className="mb-2 text-sm font-semibold">Comentarios y notas bajas</h3>
              {data.comments.length === 0 ? (
                <p className="text-sm text-ink-3">Aún no hay comentarios.</p>
              ) : (
                <ul className="space-y-2">
                  {data.comments.map((c) => (
                    <li key={c.id} className="rounded-2xl border border-line p-4 text-sm">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
                        <Badge tone={c.score >= 4 ? "success" : c.score === 3 ? "neutral" : "danger"}>{c.score} · {SCORE_LABELS[c.score]}</Badge>
                        <span>{c.patient} · con {c.doctor} · {dateLabel(c.respondedAt)}</span>
                      </div>
                      {c.comment ? <p className="mt-2 text-ink">{c.comment}</p> : <p className="mt-2 text-ink-3">Sin comentario.</p>}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-ink-3">Con nota 1 o 2 se crea la tarea «Llamar a paciente insatisfecho» para el Administrador.</p>
            </div>
          ) : (
            <p className="text-xs text-ink-3">Los comentarios y las notas por profesional los ve el Administrador.</p>
          )}
        </>
      )}
    </section>
  );
}
