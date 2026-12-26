"use client";

/**
 * Rediseño fase 4 · La sala, a la derecha de cualquier pantalla. Una ficha abierta a la vez y las demás personas
 * bloqueadas. El resto de la app se sigue usando a la izquierda con la cuenta de siempre.
 *
 * Lo escrito se guarda solo en el servidor. Si la ficha se bloquea con algo sin guardar (se cayó internet), queda en la
 * memoria de esta pestaña, sin mostrarse, hasta que la misma persona la vuelva a abrir. Nunca se guarda en el equipo.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dumbbell, Lock, X } from "lucide-react";
import { PackageMinus } from "lucide-react";
import { openLowStock } from "@/presentation/inventory/api";
import { Button, IconButton, Skeleton, cn, useToast } from "@/presentation/ui";
import type { AlertKey } from "@/lib/clinical/background";
import type { Values } from "@/lib/sala-kine/ficha";
import { SESSION_BACK_EVENT } from "@/presentation/shell/useShell";
import PinEntry from "./PinEntry";
import ReplacementFlow from "./ReplacementFlow";
import { Alerts, ClosedView, OpenForm, StartForm } from "./FichaForm";
import { SALA_CHANGED, hourOf, sala, type Ficha, type SalaData, type SalaPerson } from "./salaApi";

const IDLE_MS = 120_000;
const WARN_MS = 15_000;
const SAVE_MS = 800;
const TOUCH_MS = 40_000;

const stateOf = (p: SalaPerson) => (p.noShow ? "No vino" : p.lane === "listas" ? "Terminada" : p.started ? "Sin terminar" : p.lane === "sala" ? "En sala" : "Por llegar");
const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((w) => w[0] ?? "").join("").toUpperCase();

export default function SalaPanel({ target, onTarget, onHide }: { target: string | null; onTarget: () => void; onHide: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<SalaData | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ person: SalaPerson; replace: boolean } | null>(null);
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [values, setValues] = useState<Values>({});
  const [save, setSave] = useState<"saved" | "saving" | "error">("saved");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState<number | null>(null);

  const current = useRef<Ficha | null>(null);
  const version = useRef<number | null>(null);
  const dirty = useRef<Values>({});
  const rescued = useRef(new Map<string, Values>());
  const timer = useRef<number | undefined>(undefined);
  const saving = useRef<Promise<boolean>>(Promise.resolve(true));
  const activity = useRef(Date.now());
  const opening = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const r = await sala<SalaData>("");
    if (r.ok) {
      setData(r.item);
      setFailed(null);
    } else setFailed(r.error);
  }, []);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 20_000);
    window.addEventListener(SALA_CHANGED, load);
    return () => {
      window.clearInterval(t);
      window.removeEventListener(SALA_CHANGED, load);
    };
  }, [load]);

  const keyOf = (f: Ficha) => `${f.appointmentId}|${f.professional.id}`;

  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    const f = current.current;
    if (f && Object.keys(dirty.current).length) rescued.current.set(keyOf(f), dirty.current);
    dirty.current = {};
    current.current = null;
    setFicha(null);
    setValues({});
    setError(null);
    setLeft(null);
  }, []);

  /** El servidor dice que ya está bloqueada: se tapa y se pide el PIN de nuevo. */
  const lockedOut = useCallback(
    (message: string) => {
      hide();
      toast({ tone: "error", message });
    },
    [hide, toast],
  );

  const flush = useCallback((): Promise<boolean> => {
    window.clearTimeout(timer.current);
    saving.current = saving.current.then(async () => {
      const f = current.current;
      const sending = dirty.current;
      if (!f || f.state !== "open" || !Object.keys(sending).length) return true;
      dirty.current = {};
      setSave("saving");
      const r = await sala<{ version: number }>("/ficha", "PATCH", { appointmentId: f.appointmentId, values: sending, baseVersion: version.current });
      if (r.ok) {
        version.current = r.item.version;
        if (!Object.keys(dirty.current).length) setSave("saved");
        return true;
      }
      dirty.current = { ...sending, ...dirty.current };
      setSave("error");
      if (r.status === 423 || r.status === 403) lockedOut(r.error);
      else setError(r.error);
      return false;
    });
    return saving.current;
  }, [lockedOut]);

  // Se había cerrado la sesión y volvió a entrar: se pone al día la lista y se guarda lo que quedó pendiente.
  useEffect(() => {
    const onBack = () => {
      setError(null);
      void load();
      if (Object.keys(dirty.current).length) void flush();
    };
    window.addEventListener(SESSION_BACK_EVENT, onBack);
    return () => window.removeEventListener(SESSION_BACK_EVENT, onBack);
  }, [load, flush]);

  const show = useCallback((f: Ficha) => {
    const kept = rescued.current.get(keyOf(f));
    rescued.current.delete(keyOf(f));
    current.current = f;
    dirty.current = f.state === "open" && kept ? kept : {};
    version.current = f.state === "open" ? f.version : null;
    activity.current = Date.now();
    setFicha(f);
    setValues(f.state === "new" ? {} : { ...f.values, ...dirty.current });
    setSave("saved");
    setError(null);
    setAsking(null);
    // La ficha se abre arriba, aunque la persona estuviera al final de la lista.
    scroller.current?.scrollTo({ top: 0 });
    if (Object.keys(dirty.current).length) void flush();
  }, [flush]);

  const lock = useCallback(async () => {
    await flush();
    hide();
    await sala("/ficha", "DELETE");
  }, [flush, hide]);

  const open = useCallback(
    async (p: SalaPerson) => {
      if (opening.current || current.current?.appointmentId === p.appointmentId) return;
      opening.current = true;
      const before = current.current;
      await flush();
      hide();
      setAsking({ person: p, replace: false });
      // Otro paciente del mismo profesional: no repite el PIN mientras no se haya bloqueado.
      if (before && before.professional.id === p.doctorId) {
        const r = await sala<Ficha>("/abrir", "POST", { appointmentId: p.appointmentId });
        if (r.ok) show(r.item);
      } else if (before) await sala("/ficha", "DELETE");
      opening.current = false;
    },
    [flush, hide, show],
  );

  // Pedido desde el tablero de la izquierda.
  useEffect(() => {
    if (!target || !data) return;
    const p = data.people.find((x) => x.appointmentId === target);
    onTarget();
    if (p) void open(p);
  }, [target, data, open, onTarget]);

  // Bloqueo por inactividad: cuenta solo lo que se hace dentro de este panel, porque al lado puede estar otra persona.
  const touch = () => {
    activity.current = Date.now();
  };
  const isOpen = Boolean(ficha);
  useEffect(() => {
    if (!isOpen) return;
    let lastTouch = Date.now();
    const t = window.setInterval(() => {
      const rest = IDLE_MS - (Date.now() - activity.current);
      setLeft(rest <= WARN_MS ? Math.max(0, Math.ceil(rest / 1000)) : null);
      if (rest <= 0) return void lock();
      const f = current.current;
      if (f && activity.current > lastTouch && Date.now() - lastTouch > TOUCH_MS) {
        lastTouch = Date.now();
        void sala("/ficha", "POST", { action: "touch", appointmentId: f.appointmentId }).then((r) => {
          if (!r.ok && (r.status === 423 || r.status === 403)) lockedOut(r.error);
        });
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [isOpen, lock, lockedOut]);

  // Al cerrar o recargar la pestaña se alcanza a guardar lo último y la ficha queda bloqueada.
  useEffect(() => {
    const bye = () => {
      const f = current.current;
      if (!f) return;
      if (f.state === "open" && Object.keys(dirty.current).length) void sala("/ficha", "PATCH", { appointmentId: f.appointmentId, values: dirty.current, baseVersion: version.current }, true);
    };
    window.addEventListener("pagehide", bye);
    return () => window.removeEventListener("pagehide", bye);
  }, []);

  const change = (patch: Values) => {
    touch();
    setError(null);
    setValues((v) => ({ ...v, ...patch }));
    dirty.current = { ...dirty.current, ...patch };
    setSave("saving");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), SAVE_MS);
  };

  const act = async (body: Record<string, unknown>) => {
    const f = current.current;
    if (!f || busy) return false;
    setBusy(true);
    setError(null);
    const saved = await flush();
    const r = saved ? await sala<Ficha | null>("/ficha", "POST", { ...body, appointmentId: f.appointmentId }) : null;
    setBusy(false);
    if (!r) return false;
    if (!r.ok) {
      if (r.status === 423) lockedOut(r.error);
      else setError(r.error);
      return false;
    }
    if (r.item) show(r.item);
    else hide();
    void load();
    window.dispatchEvent(new CustomEvent(SALA_CHANGED));
    return true;
  };

  /** Anota alergias o contraindicaciones sin tocar lo que se está escribiendo abajo. */
  const note = async (key: AlertKey, text: string) => {
    touch();
    const id = current.current?.appointmentId;
    if (!id) return "La ficha se bloqueó. Pon tu PIN para seguir.";
    const r = await sala<Ficha>("/ficha", "POST", { action: "note", appointmentId: id, key, text });
    if (!r.ok) {
      if (r.status === 423) lockedOut(r.error);
      return r.error;
    }
    if (current.current?.appointmentId === id) {
      current.current = { ...current.current, alerts: r.item.alerts, canNote: r.item.canNote };
      setFicha(current.current);
    }
    return null;
  };

  const people = useMemo(() => {
    const order = { sala: 0, llegar: 1, listas: 2 } as const;
    return [...(data?.people ?? [])].sort((a, b) => order[a.lane ?? "listas"] - order[b.lane ?? "listas"] || a.startAt.localeCompare(b.startAt));
  }, [data]);
  const others = people.filter((p) => p.appointmentId !== ficha?.appointmentId);

  return (
    <aside aria-label="Sala de kinesiología" onPointerDown={touch} onKeyDown={touch} onWheel={touch} className="flex h-full min-h-0 flex-col bg-surface">
      <header className="flex items-center gap-2 border-b border-line px-4 py-3">
        <Dumbbell className="h-5 w-5 text-accent-strong" aria-hidden />
        <h2 className="flex-1 font-display text-base font-bold text-ink">Sala</h2>
        <IconButton icon={PackageMinus} label="Se está acabando un insumo" onClick={openLowStock} />
        {ficha ? <Button size="sm" variant="secondary" icon={Lock} onClick={() => void lock()}>Bloquear</Button> : null}
        <IconButton icon={X} label="Ocultar la sala" onClick={() => void lock().then(onHide)} />
      </header>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {!data ? (
          failed ? <div className="flex flex-col gap-3 text-sm text-ink-2"><p role="alert">{failed}</p><Button variant="secondary" onClick={() => void load()}>Reintentar</Button></div> : <div className="flex flex-col gap-2"><Skeleton className="h-16 rounded-2xl" /><Skeleton className="h-16 rounded-2xl" /></div>
        ) : asking?.replace ? (
          <ReplacementFlow key={asking.person.appointmentId} person={asking.person} data={data} onBack={() => setAsking({ person: asking.person, replace: false })} onOpened={(f) => show(f)} />
        ) : (
          <div className="flex flex-col gap-4">
            {ficha ? (
              <section aria-label={`Ficha de ${ficha.patient.name}`} className="flex flex-col gap-4 rounded-[20px] border border-accent/60 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-display text-lg font-bold text-ink">{ficha.patient.name}</p>
                    <p className="text-sm text-ink-2">{[ficha.patient.age !== null ? `${ficha.patient.age} años` : "", hourOf(ficha.startAt), ficha.professional.name].filter(Boolean).join(" · ")}</p>
                  </div>
                  {ficha.state === "open" ? <span role="status" className={cn("shrink-0 text-xs", save === "error" ? "font-semibold text-danger" : "text-ink-3")}>{save === "saving" ? "Guardando…" : save === "error" ? "Sin guardar" : "Guardado"}</span> : null}
                </div>
                {ficha.mode === "limited" ? <p className="rounded-2xl bg-surface-2 px-3 py-2 text-sm text-ink-2">Sin autorización: puedes anotar la sesión de hoy, sin ver el historial.</p> : null}
                <Alerts key={`${ficha.appointmentId}-antecedentes`} ficha={ficha} onSave={note} />
                {ficha.state === "new" ? <StartForm key={ficha.appointmentId} ficha={ficha} busy={busy} onStart={(typeKey, signerName) => void act({ action: "start", typeKey, signerName })} /> : null}
                {ficha.state === "open" ? <OpenForm key={ficha.appointmentId} ficha={ficha} values={values} onChange={change} busy={busy} error={error} onClose={() => void act({ action: "close", values: {}, baseVersion: null }).then((ok) => ok && toast({ tone: "success", message: "Sesión terminada y guardada." }))} /> : null}
                {ficha.state === "closed" ? <ClosedView key={ficha.appointmentId} ficha={ficha} busy={busy} onCorrect={(text) => act({ action: "correct", text })} /> : null}
                {error && ficha.state !== "open" ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
              </section>
            ) : (
              <p className="text-sm text-ink-2">{people.length ? "Toca a una persona y pon tu PIN para abrir su ficha." : data.kines.length ? "Hoy no hay pacientes de kinesiología agendados." : "Para usar la sala, anota la profesión «Kinesiólogo» de quienes atienden, en Equipo."}</p>
            )}

            <ul className="flex flex-col gap-2">
              {others.map((p) => {
                const active = asking?.person.appointmentId === p.appointmentId;
                return (
                  <li key={p.appointmentId} className={cn("rounded-[20px] border bg-surface", active ? "border-accent" : "border-line")}>
                    <button type="button" aria-expanded={active} onClick={() => (active ? setAsking(null) : void open(p))} className="flex w-full items-center gap-3 rounded-[20px] p-3 text-left hover:bg-surface-2">
                      <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 text-sm font-bold text-ink-2">{initials(p.name)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-ink">{p.name}</span>
                        <span className="block truncate text-xs text-ink-2">{hourOf(p.startAt)} · {p.doctor}</span>
                      </span>
                      <span className={cn("shrink-0 text-xs font-medium", p.started ? "text-warning" : "text-ink-3")}>{stateOf(p)}</span>
                      <Lock className="h-4 w-4 shrink-0 text-ink-3" aria-label="Bloqueada" />
                    </button>
                    {active ? (
                      <div className="flex flex-col gap-3 px-3 pb-3">
                        <PinEntry
                          label={`PIN de ${p.doctor}`}
                          onSubmit={async (pin) => {
                            const r = await sala<Ficha>("/abrir", "POST", { appointmentId: p.appointmentId, professionalId: p.doctorId, pin });
                            if (!r.ok) {
                              if (r.code === "REPLACEMENT_NEEDED") setAsking({ person: p, replace: true });
                              return r.error;
                            }
                            show(r.item);
                            return null;
                          }}
                        />
                        <button type="button" onClick={() => setAsking({ person: p, replace: true })} className="self-start text-sm font-semibold text-accent-strong hover:underline">Lo atiende otra persona</button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
      {left !== null && ficha ? (
        <button type="button" onClick={touch} className="m-3 rounded-full bg-ink px-4 py-2.5 text-sm font-semibold text-surface">Se bloquea en {left} s · Seguir aquí</button>
      ) : null}
    </aside>
  );
}
