"use client";

/**
 * Llamar a varias personas, una tras otra, sin telefonía: se llama con el teléfono o por WhatsApp y aquí
 * se anota qué pasó. Cada resultado queda en Seguimiento (tarea hecha) y, si es interesado, como nota en
 * su ficha. Va en un panel al costado para poder agendar o buscar algo mientras se conversa.
 * Con el foco en el panel: 1 a 6 anotan el resultado y S pasa a la siguiente persona.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Loader2, Phone, SkipForward } from "lucide-react";
import { CALL_OUTCOMES, type CallOutcome, type ContactDTO } from "@/lib/crm/contacts";
import { Field, Select, SidePanel, Textarea } from "@/presentation/ui";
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
  no_contesta: "hover:border-field",
  volver_a_llamar: "hover:border-accent",
  interesado: "hover:border-success",
  agendo: "hover:border-success",
  no_interesa: "hover:border-danger",
  numero_equivocado: "hover:border-danger",
};
const CALLBACK_DAYS = [1, 2, 3, 7, 14].map((d) => ({ value: String(d), label: d === 1 ? "Mañana" : d === 7 ? "En una semana" : d === 14 ? "En dos semanas" : `En ${d} días` }));

export default function CallQueue({ queue, now, onLog, onClose }: Props) {
  const [index, setIndex] = useState(0);
  const [note, setNote] = useState("");
  const [days, setDays] = useState("2");
  const [busy, setBusy] = useState<CallOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tally, setTally] = useState<Partial<Record<CallOutcome, number>>>({});
  const [skipped, setSkipped] = useState(0);
  const [flash, setFlash] = useState<string | null>(null);
  const focused = useRef(false);
  const total = queue.length;
  const current = queue[index] ?? null;
  const done = index >= total;
  const progress = total ? Math.round((Math.min(index, total) / total) * 100) : 100;

  const advance = useCallback(() => {
    setNote("");
    setError(null);
    setIndex((i) => i + 1);
  }, []);
  const skip = useCallback(() => {
    setSkipped((s) => s + 1);
    advance();
  }, [advance]);

  const record = useCallback(
    async (outcome: CallOutcome) => {
      if (!current || busy) return;
      setBusy(outcome);
      setError(null);
      const res = await onLog(current.key, outcome, note.trim(), outcome === "volver_a_llamar" ? Number(days) : null);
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

  // Solo con el foco dentro del panel y fuera de los campos: el resto de la app se sigue usando.
  const onKey = (e: KeyboardEvent) => {
    if (done || e.ctrlKey || e.metaKey || e.altKey || /^(TEXTAREA|INPUT|SELECT)$/.test((e.target as HTMLElement).tagName)) return;
    const n = Number(e.key);
    if (n >= 1 && n <= CALL_OUTCOMES.length) {
      e.preventDefault();
      void record(CALL_OUTCOMES[n - 1].key);
    } else if (e.key.toLowerCase() === "s") {
      e.preventDefault();
      skip();
    }
  };

  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(null), 1600);
    return () => window.clearTimeout(t);
  }, [flash]);

  const called = useMemo(() => Object.values(tally).reduce((a, b) => a + (b ?? 0), 0), [tally]);
  const phone = current?.phone.replace(/[^0-9]/g, "") ?? "";

  return (
    <SidePanel
      open
      onClose={onClose}
      width={520}
      title={done ? "Llamadas" : total === 1 ? "Llamar" : `Llamada ${index + 1} de ${total}`}
      description={done ? undefined : "Llama desde tu teléfono y anota aquí cómo te fue."}
      footer={
        done ? (
          <>
            <Link href="/crm/interesados?vista=seguimiento" className={btnClass("quiet", "sm")}>Ver a quién volver a llamar</Link>
            <button type="button" onClick={onClose} className={btnClass("primary", "sm")}>Listo</button>
          </>
        ) : total > 1 ? (
          <>
            <button type="button" onClick={() => setIndex(total)} className={btnClass("quiet", "sm")}>Terminar aquí</button>
            <button type="button" onClick={skip} className={btnClass("quiet", "sm")}>
              <SkipForward className="h-4 w-4" strokeWidth={2} /> Pasar a la siguiente
            </button>
          </>
        ) : undefined
      }
      notice={error ? <p role="alert" className="text-sm text-danger">{error}</p> : undefined}
    >
      <div onKeyDown={onKey}>
        {total > 1 ? (
          <div className="mb-5 h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label="Avance de las llamadas" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
            <div className="h-full rounded-full bg-accent transition-[width] duration-500 [transition-timing-function:cubic-bezier(.22,1,.36,1)]" style={{ width: `${progress}%` }} />
          </div>
        ) : null}

        {done ? (
          <div className="zs-in flex flex-col items-center gap-3 py-6 text-center">
            <svg viewBox="0 0 52 52" className="h-14 w-14" aria-hidden="true">
              <circle cx="26" cy="26" r="24" fill="none" stroke="rgb(var(--rd-accent) / .25)" strokeWidth="3" />
              <path d="M15 27l7 7 15-16" fill="none" stroke="rgb(var(--rd-accent-strong))" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" className="zs-check-draw" />
            </svg>
            <div>
              <p className="font-display text-[20px] font-bold text-ink">Terminaste</p>
              <p className="text-[15px] text-ink-2">
                {called} {called === 1 ? "llamada anotada" : "llamadas anotadas"}
                {skipped ? ` · ${skipped} sin llamar` : ""}
              </p>
            </div>
            {called ? (
              <ul className="flex flex-wrap justify-center gap-1.5">
                {CALL_OUTCOMES.filter((o) => tally[o.key]).map((o, i) => (
                  <li key={o.key} className="zs-pop-item rounded-full bg-surface-2 px-3 py-1 text-sm text-ink-2" style={{ "--k": i } as CSSProperties}>
                    {o.label} · <b className="tabular-nums text-ink">{tally[o.key]}</b>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : current ? (
          <div className="flex flex-col gap-5">
            <div
              key={current.key}
              tabIndex={-1}
              ref={(el) => {
                if (!el || focused.current) return;
                focused.current = true;
                el.focus({ preventScroll: true });
              }}
              className="zs-call-in rounded-2xl border border-line bg-surface p-4 outline-none"
            >
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-accent-soft text-sm font-semibold text-accent-strong">{initialsOf(current.name)}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[17px] font-semibold text-ink">{current.name}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-2">
                    <LifecycleChip value={current.lifecycle} />
                    {current.channel ? (
                      <span className="inline-flex items-center gap-1">
                        <ChannelIcon channel={current.channel as LeadChannel} className="h-3.5 w-3.5" />
                        {channelLabel(current.channel)}
                      </span>
                    ) : null}
                    {current.stage ? <span>· {current.stage.name}</span> : null}
                    <span>· {current.lastTouchAt ? `último contacto ${ago(current.lastTouchAt, now)}` : "nunca le han llamado"}</span>
                  </p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <a href={`tel:${current.phone.replace(/[^+0-9]/g, "")}`} className={btnClass("primary", "sm", "tabular-nums")}>
                  <Phone className="h-4 w-4" strokeWidth={2} /> {current.phone}
                </a>
                {phone ? (
                  <a href={`https://wa.me/${phone}`} target="_blank" rel="noopener noreferrer" className={btnClass("quiet", "sm")}>
                    <ChannelIcon channel="whatsapp" className="h-4 w-4" /> WhatsApp
                  </a>
                ) : null}
              </div>
            </div>

            <Field label="Nota" optional>
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} placeholder="Lo que conversaron, en una línea" />
            </Field>

            <Field label="Si hay que volver a llamar, ¿cuándo?">
              <Select ariaLabel="Cuándo volver a llamar" value={days} onChange={setDays} options={CALLBACK_DAYS} />
            </Field>

            <div>
              <div className="mb-2 flex min-h-[24px] items-center justify-between gap-2">
                <p className="text-[15px] font-semibold text-ink">¿Cómo te fue?</p>
                {flash ? <span role="status" className="zs-pop-item text-sm font-medium text-accent-strong">✓ {flash}</span> : null}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {CALL_OUTCOMES.map((o) => (
                  <button
                    key={o.key}
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void record(o.key)}
                    className={cn(
                      "flex min-h-[64px] flex-col items-start justify-center gap-0.5 rounded-xl border border-field bg-surface px-3.5 py-2.5 text-left outline-none transition-[border-color,box-shadow] duration-200 hover:shadow-sm focus-visible:ring-[3px] focus-visible:ring-accent/40 disabled:opacity-60",
                      OUTCOME_TONE[o.key],
                    )}
                  >
                    <span className="flex items-center gap-2 text-[15px] font-semibold text-ink">
                      {o.label}
                      {busy === o.key ? <Loader2 className="h-4 w-4 animate-spin text-ink-3" /> : null}
                    </span>
                    <span className="text-[13px] leading-snug text-ink-2">{o.hint}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </SidePanel>
  );
}
