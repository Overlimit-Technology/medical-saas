"use client";

/**
 * Llamadas en cola (Seedly "Dialer / call queues"), sin telefonía: se llama con el teléfono o por
 * WhatsApp y aquí se anota el resultado. Cada resultado queda en Seguimiento (tarea hecha) y, si es
 * interesado, como nota en su ficha. La tarjeta sale hacia la izquierda y entra la siguiente; la barra
 * de avance se llena; al terminar, un ✓ se dibuja con el resumen (referencia Moxen "Despegue").
 * Atajos: 1 a 6 para los resultados, S para saltar.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { Loader2, Phone, SkipForward, X } from "lucide-react";
import { CALL_OUTCOMES, type CallOutcome, type ContactDTO } from "@/lib/crm/contacts";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import { ChannelIcon } from "@/presentation/interesados/components/channels";
import { ago, initialsOf } from "@/presentation/interesados/leadInsights";
import { channelLabel } from "./useContacts";
import type { LeadChannel } from "@/domain/leads/entities/Lead";
import { LifecycleChip } from "./parts";

type Props = {
  queue: ContactDTO[];
  now: Date;
  onLog: (key: string, outcome: CallOutcome, note: string, callbackDays: number | null) => Promise<{ ok: boolean; error?: string; moved?: string | null }>;
  onClose: () => void;
};

const OUTCOME_TONE: Record<CallOutcome, string> = {
  no_contesta: "hover:border-slate-300",
  volver_a_llamar: "hover:border-accent/60",
  interesado: "hover:border-success/50",
  agendo: "hover:border-success/50",
  no_interesa: "hover:border-danger/40",
  numero_equivocado: "hover:border-danger/40",
};

export default function CallQueue({ queue, now, onLog, onClose }: Props) {
  const [index, setIndex] = useState(0);
  const [note, setNote] = useState("");
  const [days, setDays] = useState(2);
  const [busy, setBusy] = useState<CallOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tally, setTally] = useState<Partial<Record<CallOutcome, number>>>({});
  const [skipped, setSkipped] = useState(0);
  const [flash, setFlash] = useState<string | null>(null);
  const total = queue.length;
  const current = queue[index] ?? null;
  const done = index >= total;
  const progress = total ? Math.round((Math.min(index, total) / total) * 100) : 100;

  const advance = useCallback(() => {
    setNote("");
    setError(null);
    setIndex((i) => i + 1);
  }, []);

  const record = useCallback(
    async (outcome: CallOutcome) => {
      if (!current || busy) return;
      setBusy(outcome);
      setError(null);
      const res = await onLog(current.key, outcome, note.trim(), outcome === "volver_a_llamar" ? days : null);
      setBusy(null);
      if (!res.ok) {
        setError(res.error ?? "No se pudo guardar. Inténtalo de nuevo.");
        return;
      }
      setTally((t) => ({ ...t, [outcome]: (t[outcome] ?? 0) + 1 }));
      setFlash(res.moved ? `Pasó a «${res.moved}»` : CALL_OUTCOMES.find((o) => o.key === outcome)?.label ?? null);
      advance();
    },
    [current, busy, onLog, note, days, advance],
  );

  // Atajos de teclado (fuera del campo de nota).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && /^(TEXTAREA|INPUT|SELECT)$/.test(el.tagName)) return;
      if (e.key === "Escape") return onClose();
      if (done) return;
      const n = Number(e.key);
      if (n >= 1 && n <= CALL_OUTCOMES.length) {
        e.preventDefault();
        void record(CALL_OUTCOMES[n - 1].key);
      } else if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        setSkipped((s) => s + 1);
        advance();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [record, advance, done, onClose]);

  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(null), 1600);
    return () => window.clearTimeout(t);
  }, [flash]);

  const called = useMemo(() => Object.values(tally).reduce((a, b) => a + (b ?? 0), 0), [tally]);
  const phone = current?.phone.replace(/[^0-9]/g, "") ?? "";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="zs-overlay-in absolute inset-0 bg-[#0d1b2a]/35 backdrop-blur-[2px]" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label="Llamadas en cola" className="zs-modal-in relative z-10 flex w-full max-w-[540px] flex-col overflow-hidden rounded-[24px] bg-white shadow-[0_30px_80px_-30px_rgba(13,27,42,.55)]">
        <header className="px-6 pb-3 pt-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-[17px] font-bold tracking-[-0.3px] text-slate-900">Llamadas en cola</h2>
              <p className="text-[12.5px] text-slate-500">{done ? `${total} de ${total}` : `${index + 1} de ${total}`} · atajos 1–6 y S para saltar</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Cerrar" className="grid h-8 w-8 place-items-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700">
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
          <div className="mt-3 h-1 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
            <div className="h-full rounded-full bg-accent transition-[width] duration-500 [transition-timing-function:cubic-bezier(.22,1,.36,1)]" style={{ width: `${progress}%` }} />
          </div>
        </header>

        {done ? (
          <div className="zs-in flex flex-col items-center gap-3 px-6 pb-6 pt-4 text-center">
            <svg viewBox="0 0 52 52" className="h-14 w-14" aria-hidden="true">
              <circle cx="26" cy="26" r="24" fill="none" stroke="rgb(var(--rd-accent) / .25)" strokeWidth="3" />
              <path d="M15 27l7 7 15-16" fill="none" stroke="rgb(var(--rd-accent-strong))" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" className="zs-check-draw" />
            </svg>
            <div>
              <p className="font-display text-[18px] font-bold text-slate-900">Cola terminada</p>
              <p className="text-[13px] text-slate-500">
                {called} {called === 1 ? "llamada anotada" : "llamadas anotadas"}
                {skipped ? ` · ${skipped} ${skipped === 1 ? "saltada" : "saltadas"}` : ""}
              </p>
            </div>
            {called ? (
              <ul className="flex flex-wrap justify-center gap-1.5">
                {CALL_OUTCOMES.filter((o) => tally[o.key]).map((o, i) => (
                  <li key={o.key} className="zs-pop-item rounded-full bg-slate-100 px-2.5 py-1 text-[12px] text-slate-700" style={{ "--k": i } as CSSProperties}>
                    {o.label} · <b className="tabular-nums">{tally[o.key]}</b>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="mt-2 flex gap-2">
              <Link href="/crm/interesados?vista=seguimiento" className={btnClass("quiet", "sm")}>
                Ver el seguimiento
              </Link>
              <button type="button" onClick={onClose} className={btnClass("primary", "sm")}>
                Listo
              </button>
            </div>
          </div>
        ) : current ? (
          <div className="flex flex-col gap-4 px-6 pb-5">
            {/* La tarjeta de la persona: entra desde la derecha cada vez que cambia. */}
            <div key={current.key} className="zs-call-in rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white text-[13px] font-semibold text-slate-600 shadow-sm">{initialsOf(current.name)}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold text-slate-900">{current.name}</p>
                  <p className="flex flex-wrap items-center gap-x-2 text-[12px] text-slate-500">
                    <LifecycleChip value={current.lifecycle} />
                    {current.channel ? (
                      <span className="inline-flex items-center gap-1">
                        <ChannelIcon channel={current.channel as LeadChannel} className="h-3 w-3" />
                        {channelLabel(current.channel)}
                      </span>
                    ) : null}
                    {current.stage ? <span>· {current.stage.name}</span> : null}
                    <span>· {current.lastTouchAt ? `último contacto ${ago(current.lastTouchAt, now)}` : "sin contacto previo"}</span>
                  </p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <a href={`tel:${current.phone.replace(/[^+0-9]/g, "")}`} className={btnClass("primary", "sm", "!h-9 tabular-nums")}>
                  <Phone className="h-4 w-4" strokeWidth={2} /> {current.phone}
                </a>
                {phone ? (
                  <a href={`https://wa.me/${phone}`} target="_blank" rel="noopener noreferrer" className={btnClass("quiet", "sm", "!h-9")}>
                    <ChannelIcon channel="whatsapp" className="h-4 w-4" /> WhatsApp
                  </a>
                ) : null}
                {flash ? <span className="zs-pop-item ml-auto text-[12px] font-medium text-accent-strong">✓ {flash}</span> : null}
              </div>
            </div>

            <label className="flex flex-col gap-1 text-[12px] font-medium text-slate-600">
              Nota (opcional)
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={500}
                rows={2}
                placeholder="Lo que conversaron, en una línea"
                className="resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-900 outline-none transition focus:border-accent focus:ring-[3px] focus:ring-accent/20"
              />
            </label>

            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Resultado</p>
                <label className="flex items-center gap-1.5 text-[12px] text-slate-500">
                  Volver a llamar en
                  <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="rounded-lg border border-slate-200 bg-white px-1.5 py-0.5 text-[12px] text-slate-800 outline-none focus:border-accent">
                    {[1, 2, 3, 7, 14].map((d) => (
                      <option key={d} value={d}>
                        {d} {d === 1 ? "día" : "días"}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {CALL_OUTCOMES.map((o, i) => (
                  <button
                    key={o.key}
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void record(o.key)}
                    title={o.hint}
                    className={cn(
                      "group flex flex-col items-start gap-0.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left outline-none transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-px hover:shadow-[0_8px_18px_-14px_rgba(13,27,42,.5)] focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-60",
                      OUTCOME_TONE[o.key],
                    )}
                  >
                    <span className="flex w-full items-center justify-between gap-2 text-[13px] font-medium text-slate-900">
                      {o.label}
                      {busy === o.key ? <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" /> : <kbd className="font-sans text-[10.5px] text-slate-300">{i + 1}</kbd>}
                    </span>
                    <span className="line-clamp-1 text-[11px] text-slate-400">{o.hint}</span>
                  </button>
                ))}
              </div>
            </div>

            {error ? (
              <p role="alert" className="text-[12.5px] text-danger">
                {error}
              </p>
            ) : null}

            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setSkipped((s) => s + 1);
                  advance();
                }}
                className={btnClass("quiet", "sm")}
              >
                <SkipForward className="h-3.5 w-3.5" strokeWidth={2} /> Saltar
              </button>
              <button type="button" onClick={() => setIndex(total)} className="text-[12.5px] font-medium text-slate-500 hover:text-slate-900">
                Terminar la cola
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
