"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarPlus, ChevronLeft, ChevronRight, DoorOpen, Dumbbell, Play, RefreshCw, Timer, UserRoundCheck } from "lucide-react";
import { Button, EmptyState, ErrorState, Skeleton, cn, useToast } from "@/presentation/ui";
import ChargePanel from "@/presentation/caja/ChargePanel";
import AppointmentPanel from "@/presentation/agenda/nueva/AppointmentPanel";
import { addDays, chileMinutes, hhmm, labelDay, toInstant, todayStr } from "@/presentation/agenda/nueva/time";
import { doctorName, patientName, visibleState, type AgendaAppointment, type AgendaContext } from "@/presentation/agenda/nueva/types";

type Plan = {
  id: string;
  name: string;
  status: string;
  patient: { id: string; fullName: string };
  sessions: { total: number; completed: number; scheduled: number; confirmed: number; nextSessionAt: string | null };
  appointments: { doctorId: string; status: string }[];
};

type Lane = "llegar" | "sala" | "listas";

const LANES: { key: Lane; title: string; hint: string; icon: typeof Timer }[] = [
  { key: "llegar", title: "Por llegar", hint: "Agendados para hoy que aún no llegan.", icon: Timer },
  { key: "sala", title: "En sala", hint: "Llegaron: en espera o haciendo su sesión.", icon: Dumbbell },
  { key: "listas", title: "Terminadas", hint: "Sesiones atendidas o que no vinieron.", icon: UserRoundCheck },
];

const isKine = (profession: string | null | undefined) => /kine|fisio/i.test(profession ?? "");

function laneOf(a: AgendaAppointment): Lane | null {
  if (a.status === "CANCELLED") return null;
  if (a.status === "COMPLETED" || a.status === "NO_SHOW") return "listas";
  return a.arrivedAt ? "sala" : "llegar";
}

/**
 * Sala de kinesiología: en una sola vista las sesiones del día (por llegar, en sala, terminadas),
 * con el avance de cada plan, y los pacientes en tratamiento a los que les falta agendar sesión.
 * Las acciones de cada cita (llegó, iniciar, cobrar, reprogramar) son las mismas de la Agenda.
 */
export default function SalaKine() {
  const toast = useToast();
  const [ctx, setCtx] = useState<AgendaContext | null>(null);
  const [date, setDate] = useState(todayStr());
  const [items, setItems] = useState<AgendaAppointment[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [kineFilter, setKineFilter] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [charging, setCharging] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setStatus("loading");
      try {
        const from = toInstant(date, 0).toISOString();
        const to = toInstant(addDays(date, 1), 0).toISOString();
        const [c, a, p] = await Promise.all([
          ctx ? Promise.resolve({ ok: true, data: ctx }) : fetch("/api/agenda/contexto", { cache: "no-store" }).then((r) => r.json()),
          fetch(`/api/appointments?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { cache: "no-store" }).then((r) => r.json()),
          fetch("/api/treatment-plans?status=ACTIVE", { cache: "no-store" }).then((r) => r.json()).catch(() => null),
        ]);
        if (!c?.ok || !a?.ok) throw new Error();
        if (!ctx) {
          setCtx(c.data);
          const me = c.data.me as { id: string; role: string };
          if (me.role === "DOCTOR") setKineFilter(me.id);
        }
        setItems(a.items ?? []);
        setPlans(p?.ok ? p.items ?? [] : []);
        setStatus("ready");
      } catch {
        if (!silent) setStatus("error");
      }
    },
    [ctx, date],
  );

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  // La sala se refresca sola cada 30 s (llegadas que marca recepción, sesiones que se cierran).
  useEffect(() => {
    const t = window.setInterval(() => void load(true), 30_000);
    return () => window.clearInterval(t);
  }, [load]);

  const kines = useMemo(() => {
    if (!ctx) return [];
    const list = ctx.doctors.filter((d) => isKine(d.profession));
    return list.length ? list : ctx.doctors; // sin profesión registrada: se muestran todos
  }, [ctx]);
  const kineIds = useMemo(() => new Set(kines.map((k) => k.id)), [kines]);
  const noKineProfession = !!ctx && !ctx.doctors.some((d) => isKine(d.profession));

  const dayItems = useMemo(
    () =>
      items
        .filter((a) => kineIds.has(a.doctorId) && (!kineFilter || a.doctorId === kineFilter))
        .sort((x, y) => x.startAt.localeCompare(y.startAt)),
    [items, kineIds, kineFilter],
  );

  const byLane = useMemo(() => {
    const out: Record<Lane, AgendaAppointment[]> = { llegar: [], sala: [], listas: [] };
    for (const a of dayItems) {
      const lane = laneOf(a);
      if (lane) out[lane].push(a);
    }
    return out;
  }, [dayItems]);

  // Pacientes con plan activo y sesiones pendientes de agendar (sin próxima sesión).
  const toSchedule = useMemo(
    () =>
      plans
        .filter((p) => !kineFilter || p.appointments.some((a) => a.doctorId === kineFilter))
        .filter((p) => p.appointments.some((a) => kineIds.has(a.doctorId)))
        .filter((p) => !p.sessions.nextSessionAt)
        .slice(0, 12),
    [plans, kineFilter, kineIds],
  );
  const activePlans = useMemo(
    () => plans.filter((p) => p.appointments.some((a) => kineIds.has(a.doctorId)) && (!kineFilter || p.appointments.some((a) => a.doctorId === kineFilter))),
    [plans, kineIds, kineFilter],
  );

  const markArrived = async (a: AgendaAppointment) => {
    const res = await fetch(`/api/appointments/${a.id}/arrival`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "ARRIVED", notify: true }),
    }).catch(() => null);
    const json = res ? await res.json().catch(() => null) : null;
    if (!res?.ok || json?.ok === false) {
      toast({ tone: "error", message: json?.error ?? "No se pudo marcar la llegada." });
      return;
    }
    toast({ tone: "success", message: `${patientName(a)} llegó a la sala. Se avisó a ${doctorName(a)}.` });
    void load(true);
  };

  const opened = openId ? items.find((a) => a.id === openId) ?? null : null;
  const isToday = date === todayStr();

  if (status === "error") {
    return <ErrorState title="No pudimos abrir la sala" onRetry={() => void load()} />;
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Encabezado */}
      <header className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-accent-strong">Kinesiología</p>
          <h1 className="mt-1 font-display text-[34px] font-bold leading-tight tracking-[-1px] text-ink max-sm:text-[28px]">Sala de kinesiología</h1>
          <p className="mt-1 text-sm text-ink-2">Pacientes y sesiones del día en una sola vista. Se actualiza sola.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-full border border-line bg-surface p-1">
            <button type="button" aria-label="Día anterior" onClick={() => setDate((d) => addDays(d, -1))} className="grid h-8 w-8 place-items-center rounded-full text-ink-2 hover:bg-surface-2">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => setDate(todayStr())} className={cn("h-8 rounded-full px-3 text-sm font-medium", isToday ? "bg-accent-soft text-accent-strong" : "text-ink-2 hover:bg-surface-2")}>
              Hoy
            </button>
            <button type="button" aria-label="Día siguiente" onClick={() => setDate((d) => addDays(d, 1))} className="grid h-8 w-8 place-items-center rounded-full text-ink-2 hover:bg-surface-2">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <span className="font-display text-sm font-semibold text-ink">{labelDay(date)}</span>
          <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void load(true)}>Actualizar</Button>
        </div>
      </header>

      {/* Kinesiólogos */}
      {kines.length > 1 ? (
        <div role="tablist" aria-label="Kinesiólogos" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {[{ id: "", name: "Toda la sala", profession: null as string | null }, ...kines].map((k) => {
            const active = kineFilter === k.id;
            const count = k.id ? items.filter((a) => a.doctorId === k.id && a.status !== "CANCELLED").length : items.filter((a) => kineIds.has(a.doctorId) && a.status !== "CANCELLED").length;
            return (
              <button
                key={k.id || "todos"}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setKineFilter(k.id)}
                className={cn(
                  "shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium transition",
                  active ? "border-accent bg-accent-soft text-ink shadow-sm" : "border-line bg-surface text-ink-2 hover:border-accent/60 hover:text-ink",
                )}
              >
                {k.id && ctx?.me.id === k.id ? "Mis sesiones" : k.name}
                <span className="ml-1.5 text-xs text-ink-3">{count}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {noKineProfession ? (
        <p className="rounded-2xl border border-line bg-surface-2 px-4 py-2.5 text-sm text-ink-2">
          Ningún profesional tiene la profesión &ldquo;Kinesiólogo&rdquo;, así que la sala muestra a todo el equipo. Asígnala en Equipo para que aquí aparezcan solo los kines.
        </p>
      ) : null}

      {/* Cifras */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Kpi label="En sala ahora" value={byLane.sala.length} tone="accent" />
        <Kpi label="Por llegar" value={byLane.llegar.length} />
        <Kpi label="Terminadas" value={byLane.listas.length} />
        <Kpi label="Planes en curso" value={activePlans.length} sub={toSchedule.length ? `${toSchedule.length} sin próxima sesión` : undefined} />
      </div>

      <div className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* Tablero del día */}
        <div className="grid min-w-0 gap-4 lg:grid-cols-3">
          {LANES.map((lane) => {
            const list = byLane[lane.key];
            const Icon = lane.icon;
            return (
              <section key={lane.key} aria-label={lane.title} className="flex min-w-0 flex-col gap-3 rounded-[24px] border border-line bg-surface-2/60 p-3">
                <div className="flex items-center gap-2 px-1">
                  <span className={cn("grid h-8 w-8 place-items-center rounded-full", lane.key === "sala" ? "bg-accent text-on-accent" : "bg-surface text-ink-2")}>
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-[15px] font-bold text-ink">{lane.title} <span className="text-ink-3">{list.length}</span></p>
                    <p className="truncate text-[11.5px] text-ink-3">{lane.hint}</p>
                  </div>
                </div>

                {status === "loading" ? (
                  <>
                    <Skeleton className="h-24 rounded-2xl" />
                    <Skeleton className="h-24 rounded-2xl" />
                  </>
                ) : list.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-line px-3 py-6 text-center text-sm text-ink-3">Nadie por ahora.</p>
                ) : (
                  list.map((a) => (
                    <SessionCard
                      key={a.id}
                      a={a}
                      now={now}
                      ctx={ctx}
                      onOpen={() => setOpenId(a.id)}
                      onArrived={() => void markArrived(a)}
                    />
                  ))
                )}
              </section>
            );
          })}
        </div>

        {/* Pacientes en tratamiento */}
        <aside className="flex min-w-0 flex-col gap-3 rounded-[24px] border border-line bg-surface p-4" aria-label="Pacientes en tratamiento">
          <div>
            <p className="font-display text-[15px] font-bold text-ink">Pacientes en tratamiento</p>
            <p className="text-[12px] text-ink-3">Planes activos y cuántas sesiones llevan.</p>
          </div>
          {status === "loading" ? (
            <Skeleton className="h-40 rounded-2xl" />
          ) : activePlans.length === 0 ? (
            <EmptyState title="Sin planes activos" description="Los planes se crean al agendar con 'Repetir como plan de sesiones'." />
          ) : (
            <ul className="flex flex-col gap-2">
              {activePlans.slice(0, 20).map((p) => {
                const done = p.sessions.completed;
                const total = Math.max(p.sessions.total, 1);
                const pending = !p.sessions.nextSessionAt;
                return (
                  <li key={p.id} className="rounded-2xl border border-line bg-surface-2/50 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink">{p.patient.fullName}</p>
                        <p className="truncate text-xs text-ink-3">{p.name}</p>
                      </div>
                      <span className="shrink-0 text-xs font-semibold tabular-nums text-ink-2">{done}/{total}</span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
                      <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, (done / total) * 100)}%` }} />
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                      {pending ? (
                        <span className="font-medium text-warning">Sin próxima sesión</span>
                      ) : (
                        <span className="text-ink-3">
                          Próxima: {new Date(p.sessions.nextSessionAt!).toLocaleDateString("es-CL", { weekday: "short", day: "numeric", month: "short", timeZone: "America/Santiago" })}
                        </span>
                      )}
                      {ctx?.can.edit ? (
                        <a href={`/agenda?paciente=${p.patient.id}`} className="inline-flex items-center gap-1 font-semibold text-accent-strong hover:underline">
                          <CalendarPlus className="h-3.5 w-3.5" aria-hidden /> Agendar
                        </a>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>
      </div>

      {ctx ? (
        <AppointmentPanel
          appointment={opened}
          ctx={ctx}
          now={now}
          onClose={() => setOpenId(null)}
          onChanged={() => void load(true)}
          onCharge={(id) => setCharging(id)}
          onEdit={(a) => window.location.assign(`/agenda?cita=${a.id}`)}
        />
      ) : null}
      <ChargePanel appointmentId={charging} onClose={() => setCharging(null)} onCharged={() => void load(true)} />
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: number; sub?: string; tone?: "accent" }) {
  return (
    <div className={cn("rounded-2xl border px-4 py-3", tone === "accent" ? "border-accent/50 bg-accent-soft" : "border-line bg-surface")}>
      <p className="text-[12px] font-medium text-ink-3">{label}</p>
      <p className="font-display text-2xl font-bold tabular-nums text-ink">{value}</p>
      {sub ? <p className="text-[11.5px] font-medium text-warning">{sub}</p> : null}
    </div>
  );
}

function SessionCard({
  a,
  now,
  ctx,
  onOpen,
  onArrived,
}: {
  a: AgendaAppointment;
  now: Date;
  ctx: AgendaContext | null;
  onOpen: () => void;
  onArrived: () => void;
}) {
  const st = visibleState(a, now);
  const start = chileMinutes(a.startAt);
  const end = chileMinutes(a.endAt);
  const plan = a.treatmentPlan;
  const active = a.status === "SCHEDULED" || a.status === "CONFIRMED";
  const inSession = Boolean(a.arrivedAt) && new Date(a.startAt) <= now && new Date(a.endAt) > now && active;
  const minsLeft = inSession ? Math.max(0, Math.round((new Date(a.endAt).getTime() - now.getTime()) / 60000)) : null;
  const waitingMins = a.arrivedAt && active && !inSession ? Math.max(0, Math.round((now.getTime() - new Date(a.arrivedAt).getTime()) / 60000)) : null;

  return (
    <article className={cn("rounded-2xl border bg-surface p-3 shadow-sm transition hover:shadow", inSession ? "border-accent" : "border-line")}>
      <button type="button" onClick={onOpen} className="w-full text-left">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-ink">{patientName(a)}</p>
            <p className="text-xs tabular-nums text-ink-3">{hhmm(start)}–{hhmm(end)} · {a.box.name}</p>
          </div>
          <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-ink-2">{st.label}</span>
        </div>
        {plan ? (
          <div className="mt-2">
            <div className="flex items-center justify-between text-[11.5px] text-ink-2">
              <span className="truncate">{plan.name}</span>
              <span className="shrink-0 font-semibold tabular-nums">Sesión {plan.sessionIndex ?? "?"} de {plan.totalSessions}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
              <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, ((plan.sessionIndex ?? 0) / Math.max(plan.totalSessions, 1)) * 100)}%` }} />
            </div>
          </div>
        ) : (
          <p className="mt-2 text-[11.5px] text-ink-3">Sesión suelta (sin plan)</p>
        )}
        <p className="mt-2 text-[11.5px] text-ink-3">
          {doctorName(a)}
          {minsLeft !== null ? <span className="ml-1 font-semibold text-accent-strong">· quedan {minsLeft} min</span> : null}
          {waitingMins !== null ? <span className="ml-1 font-semibold text-warning">· esperando {waitingMins} min</span> : null}
        </p>
      </button>

      {active ? (
        <div className="mt-3 flex gap-2">
          {!a.arrivedAt && ctx?.can.edit ? (
            <Button size="sm" variant="secondary" icon={DoorOpen} onClick={onArrived}>Llegó</Button>
          ) : null}
          {ctx?.can.attend && ctx.me.id === a.doctorId ? (
            <Button size="sm" icon={Play} onClick={onOpen}>Iniciar sesión</Button>
          ) : (
            <Button size="sm" variant="ghost" onClick={onOpen}>Ver</Button>
          )}
        </div>
      ) : null}
    </article>
  );
}
