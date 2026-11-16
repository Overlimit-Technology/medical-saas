"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CalendarCheck2,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ClipboardPen,
  CreditCard,
  Globe,
  Mic,
  Percent,
  Stethoscope,
  TrendingUp,
  UserX,
  Users,
  Wallet,
} from "lucide-react";
import {
  ActionChip,
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  KpiCard,
  List,
  ListRow,
  Skeleton,
  cn,
  formatCLP,
  type BadgeTone,
} from "@/presentation/ui";
import ChargePanel from "@/presentation/caja/ChargePanel";
import TodayTasks from "@/presentation/tareas/TodayTasks";
import DoctorWaitingRoom from "@/presentation/recepcion/DoctorWaitingRoom";
import { ComercialHome, FinanceHome } from "./ProfileHomes";
import { refreshShell } from "@/presentation/shell/useShell";
import { chileShortDate, chileTime, greeting, longToday } from "@/presentation/shell/format";
import type { InicioAppointment, InicioData } from "@/server/inicio/InicioService";

type Reception = Extract<InicioData, { role: "SECRETARY" }>["reception"];
type DoctorData = Extract<InicioData, { role: "DOCTOR" }>["doctor"];
type AdminData = Extract<InicioData, { role: "ADMIN" }>["admin"];

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  SCHEDULED: { label: "Por confirmar", tone: "warning" },
  CONFIRMED: { label: "Confirmada", tone: "success" },
  COMPLETED: { label: "Atendida", tone: "neutral" },
  NO_SHOW: { label: "No vino", tone: "danger" },
  CANCELLED: { label: "Cancelada", tone: "neutral" },
};

function statusOf(a: InicioAppointment, now: Date) {
  if (a.status === "COMPLETED" || a.status === "NO_SHOW") return STATUS[a.status];
  const started = new Date(a.startAt) <= now && new Date(a.endAt) > now;
  if (a.arrived && started) return { label: "En box", tone: "accent" as BadgeTone };
  if (a.arrived) return { label: "En sala de espera", tone: "accent" as BadgeTone };
  return STATUS[a.status] ?? { label: a.status, tone: "neutral" as BadgeTone };
}

export default function Inicio() {
  const [state, setState] = useState<{ status: "loading" | "error" | "ready"; data: InicioData | null }>({ status: "loading", data: null });
  const [charging, setCharging] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setState((s) => ({ ...s, status: "loading" }));
    try {
      const res = await fetch("/api/inicio", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error();
      setState({ status: "ready", data: json.data });
    } catch {
      if (!silent) setState({ status: "error", data: null });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (state.status === "loading") return <InicioSkeleton />;
  if (state.status === "error" || !state.data) {
    return (
      <Card>
        <ErrorState title="No pudimos cargar tu inicio" onRetry={() => void load()} />
      </Card>
    );
  }

  const data = state.data;
  const now = new Date(data.nowIso);
  const onCharged = () => {
    void load(true);
    refreshShell();
  };

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6">
      <header className="animate-rise">
        <p className="text-sm text-ink-2">
          {longToday(now)} · {data.clinicName}
        </p>
        <h1 className="mt-1 font-display text-3xl font-bold text-ink sm:text-4xl">
          {greeting(now)}
          {data.firstName ? `, ${data.firstName}` : ""}
        </h1>
      </header>

      {data.role === "DOCTOR" ? (
        <>
          <DoctorHome d={data.doctor} now={now} />
          <TodayTasks data={data.tasks} />
        </>
      ) : (
        <>
          <Chips reception={data.reception} admin={data.role === "ADMIN" ? data.admin : null} />
          {data.role === "ADMIN" ? <AdminKpis a={data.admin} /> : null}
          {data.role === "SECRETARY" && data.finance ? <FinanceHome f={data.finance} pendingCount={data.reception.pending.length} /> : null}
          {data.role === "SECRETARY" && data.comercial ? <ComercialHome c={data.comercial} /> : null}
          <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
            <div className="flex min-w-0 flex-col gap-6">
              {data.reception.canAgenda ? <TodayLanes r={data.reception} now={now} onCharge={setCharging} /> : null}
              {data.role === "ADMIN" ? <HealthCard a={data.admin} /> : null}
            </div>
            <div className="flex flex-col gap-6">
              <TodayTasks data={data.tasks} />
              {data.reception.canCaja ? <CashCard r={data.reception} onCharge={setCharging} /> : null}
              {data.reception.onlineBookings.length ? <OnlineBookings r={data.reception} /> : null}
              {data.role === "ADMIN" ? <TeamCard a={data.admin} /> : null}
            </div>
          </div>
        </>
      )}

      <ChargePanel appointmentId={charging} onClose={() => setCharging(null)} onCharged={onCharged} />
    </div>
  );
}

function InicioSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6" role="status" aria-label="Cargando tu inicio">
      <Skeleton className="h-4 w-56" />
      <Skeleton className="h-10 w-80" />
      <div className="flex gap-2">
        <Skeleton className="h-10 w-48 rounded-full" />
        <Skeleton className="h-10 w-40 rounded-full" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Skeleton className="h-80 rounded-2xl" />
        <Skeleton className="h-56 rounded-2xl" />
      </div>
    </div>
  );
}

function Chips({ reception, admin }: { reception: Reception; admin: AdminData | null }) {
  const chips: React.ReactNode[] = [];
  if (reception.unconfirmed > 0)
    chips.push(<ActionChip key="u" tone="warning" icon={CalendarClock} href="/agenda" label={`${reception.unconfirmed} ${reception.unconfirmed === 1 ? "cita" : "citas"} sin confirmar (hoy y mañana)`} />);
  if (reception.pending.length > 0)
    chips.push(<ActionChip key="p" tone="accent" icon={Wallet} href="/caja" label={`${reception.pending.length} por cobrar hoy`} />);
  if (reception.onlineBookings.length > 0)
    chips.push(<ActionChip key="o" icon={Globe} href="/agenda" label={`${reception.onlineBookings.length} ${reception.onlineBookings.length === 1 ? "reserva online" : "reservas online"} por confirmar`} />);
  if (admin && admin.vacationRequests > 0)
    chips.push(<ActionChip key="v" icon={Users} href="/vacaciones" label={`${admin.vacationRequests} ${admin.vacationRequests === 1 ? "solicitud" : "solicitudes"} de vacaciones`} />);
  if (admin && admin.health.length > 0)
    chips.push(<ActionChip key="h" tone="danger" icon={AlertTriangle} href="#salud" label={`${admin.health.length} ${admin.health.length === 1 ? "cosa" : "cosas"} por configurar`} />);

  if (chips.length === 0)
    return (
      <p className="flex items-center gap-2 text-sm text-ink-2 animate-rise">
        <CheckCircle2 className="h-4 w-4 text-success" aria-hidden /> Todo al día: no hay nada esperando por ti ahora.
      </p>
    );
  return (
    <div className="zs-stagger flex flex-wrap gap-2" aria-label="Lo que espera tu acción">
      {chips.map((c, i) => (
        <span key={i} style={{ ["--i" as string]: i }}>{c}</span>
      ))}
    </div>
  );
}

function TodayLanes({ r, now, onCharge }: { r: Reception; now: Date; onCharge: (id: string) => void }) {
  return (
    <Card padded={false} className="overflow-hidden animate-rise">
      <div className="flex items-start justify-between gap-3 px-5 pt-5">
        <CardHeader title="Agenda de hoy" description="Por profesional. Lo que está en box ahora aparece destacado." />
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          <Button size="sm" variant="secondary" icon={CalendarDays} onClick={() => window.location.assign("/agenda")}>Abrir agenda</Button>
        </div>
      </div>
      {r.lanes.length === 0 ? (
        <EmptyState
          compact
          icon={CalendarDays}
          title="No hay citas agendadas para hoy"
          description="Cuando agendes una, aparece aquí con su estado."
          action={<Button icon={CalendarPlus} onClick={() => window.location.assign("/agenda")}>Agendar cita</Button>}
        />
      ) : (
        <div className="flex gap-3 overflow-x-auto px-5 pb-5">
          {r.lanes.map((lane) => (
            <section key={lane.doctorId} className="w-64 shrink-0 zs-glass-inner rounded-[16px] p-2" aria-label={`Citas de ${lane.doctorName}`}>
              <header className="flex items-center gap-2 px-1.5 pb-2 pt-1">
                <Avatar name={lane.doctorName} size={28} />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{lane.doctorName}</span>
                <span className="text-xs text-ink-3">{lane.items.length}</span>
              </header>
              <ul className="flex flex-col gap-1.5">
                {lane.items.map((a) => {
                  const st = statusOf(a, now);
                  const live = new Date(a.startAt) <= now && new Date(a.endAt) > now && a.status !== "NO_SHOW";
                  const canCharge = r.canCaja && a.paymentStatus === "PENDING" && (a.arrived || new Date(a.startAt) <= now) && a.status !== "NO_SHOW";
                  return (
                    <li
                      key={a.id}
                      className={cn("rounded-lg border bg-surface p-2.5 text-sm", live ? "border-accent-strong shadow-ring" : "border-line", a.status === "COMPLETED" && "opacity-70")}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-sm font-bold tabular-nums">{chileTime(a.startAt)}</span>
                        <Badge tone={st.tone} dot>{st.label}</Badge>
                      </div>
                      <a href={`/agenda?cita=${a.id}`} className="mt-1 block truncate font-medium text-ink hover:underline">{a.patientName}</a>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <span className="truncate text-xs text-ink-3">{a.boxName}</span>
                        {canCharge ? (
                          <button type="button" onClick={() => onCharge(a.id)} className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-accent-strong hover:bg-accent-soft">
                            <CreditCard className="h-3.5 w-3.5" aria-hidden /> Cobrar
                          </button>
                        ) : a.paymentStatus === "PAID" ? (
                          <span className="text-xs text-success">Cobrada</span>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Card>
  );
}

function CashCard({ r, onCharge }: { r: Reception; onCharge: (id: string) => void }) {
  return (
    <Card className="animate-rise">
      <CardHeader title="Caja del día" action={<Button size="sm" variant="ghost" onClick={() => window.location.assign("/caja")}>Ir a Caja</Button>} />
      <p className="font-display text-3xl font-bold tabular-nums text-ink">{r.cash ? formatCLP(r.cash.net) : "—"}</p>
      <p className="mt-1 text-sm text-ink-2">{r.cash ? `${r.cash.paidCount} ${r.cash.paidCount === 1 ? "cobro" : "cobros"} hoy` : "Sin datos de caja"}</p>
      {r.pending.length ? (
        <div className="mt-4">
          <p className="mb-2 text-sm font-medium text-ink">Por cobrar ahora</p>
          <ul className="flex flex-col gap-1.5">
            {r.pending.slice(0, 4).map((p) => (
              <li key={p.id} className="flex items-center gap-2 text-sm">
                <span className="w-11 shrink-0 tabular-nums text-ink-3">{chileTime(p.startAt)}</span>
                <span className="min-w-0 flex-1 truncate">{p.patientName}</span>
                <Button size="sm" variant="soft" onClick={() => onCharge(p.id)}>Cobrar</Button>
              </li>
            ))}
          </ul>
          {r.pending.length > 4 ? <a href="/caja" className="mt-2 block text-sm font-medium text-accent-strong">Ver los {r.pending.length}</a> : null}
        </div>
      ) : (
        <p className="mt-4 flex items-center gap-2 text-sm text-success"><CheckCircle2 className="h-4 w-4" aria-hidden />Nada pendiente por cobrar</p>
      )}
    </Card>
  );
}

function OnlineBookings({ r }: { r: Reception }) {
  return (
    <Card padded={false} className="overflow-hidden animate-rise">
      <div className="px-5 pt-5">
        <CardHeader title="Reservas online por confirmar" description="Pacientes que pidieron hora desde la web." />
      </div>
      <List className="rounded-none border-x-0 border-b-0 shadow-none">
        {r.onlineBookings.map((b, i) => (
          <ListRow key={b.id} index={i} href={`/agenda?cita=${b.id}`} title={b.patientName} meta={`${chileShortDate(b.startAt)} · ${chileTime(b.startAt)} · ${b.doctorName}`} />
        ))}
      </List>
    </Card>
  );
}

function AdminKpis({ a }: { a: AdminData }) {
  const k = a.kpis;
  return (
    <section aria-label="Indicadores" className="zs-stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <div style={{ ["--i" as string]: 0 }}><KpiCard highlight label="Ingresos de hoy" value={k.incomeToday.value} previous={k.incomeToday.previous} comparisonLabel="vs mismo día semana pasada" format={formatCLP} icon={Wallet} /></div>
      <div style={{ ["--i" as string]: 1 }}><KpiCard label="Ingresos del mes" value={k.incomeMonth.value} previous={k.incomeMonth.previous} comparisonLabel="vs mismos días del mes pasado" format={formatCLP} icon={TrendingUp} /></div>
      <div style={{ ["--i" as string]: 2 }}><KpiCard label="Atendidos esta semana" value={k.seenWeek.value} previous={k.seenWeek.previous} comparisonLabel="vs semana pasada" icon={CalendarCheck2} /></div>
      <div style={{ ["--i" as string]: 3 }}><KpiCard label="No vinieron esta semana" value={k.noShowWeek.value} previous={k.noShowWeek.previous} lowerIsBetter comparisonLabel="vs semana pasada" icon={UserX} /></div>
      <div style={{ ["--i" as string]: 4 }}><KpiCard label="Ocupación de boxes hoy" value={k.boxOccupancy} format={(n) => `${Math.round(n)}%`} icon={Percent} onClick={() => window.location.assign("/reportes")} /></div>
      <p className="text-sm text-ink-2 sm:col-span-2 lg:col-span-5">
        <a href="/reportes" className="font-medium text-accent-strong hover:underline">Ver reportes completos</a> (7, 30 o 90 días contra el período anterior).
      </p>
    </section>
  );
}

function HealthCard({ a }: { a: AdminData }) {
  return (
    <Card id="salud" className="animate-rise">
      <CardHeader title="Salud de la sede" description="Lo que falta configurar para que todo funcione." />
      {a.health.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-success"><CheckCircle2 className="h-4 w-4" aria-hidden />Todo en orden.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {a.health.map((h) => (
            <li key={h.key} className="flex items-center gap-3 rounded-xl bg-warning-soft px-3 py-2.5 text-sm text-warning">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
              <span className="flex-1">{h.label}</span>
              <a href={h.href} className="font-semibold underline-offset-2 hover:underline">Resolver</a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function TeamCard({ a }: { a: AdminData }) {
  return (
    <Card className="animate-rise">
      <CardHeader title="Equipo" description="Solicitudes de vacaciones por responder." />
      {a.pendingVacations.length === 0 ? (
        <p className="text-sm text-ink-2">No hay solicitudes pendientes.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {a.pendingVacations.map((v) => (
            <li key={v.id} className="flex items-center gap-3 text-sm">
              <Avatar name={v.userName} size={32} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{v.userName}</span>
                <span className="block text-xs text-ink-3">{v.startDate} al {v.endDate}</span>
              </span>
            </li>
          ))}
          <li><a href="/vacaciones" className="text-sm font-semibold text-accent-strong">Responder solicitudes</a></li>
        </ul>
      )}
    </Card>
  );
}

function DoctorHome({ d, now }: { d: DoctorData; now: Date }) {
  const next = d.next;
  return (
    <>
      <DoctorWaitingRoom />
      <div className="zs-stagger flex flex-wrap gap-2">
        {next ? (
          <span style={{ ["--i" as string]: 0 }}>
            <ActionChip tone="accent" icon={Stethoscope} href={`/atenciones/${next.id}`} label={`Próximo: ${chileTime(next.startAt)} · ${next.patientName}`} />
          </span>
        ) : null}
        {d.openRecords.length ? (
          <span style={{ ["--i" as string]: 1 }}>
            <ActionChip tone="danger" icon={ClipboardPen} href="#fichas" label={`${d.openRecords.length} ${d.openRecords.length === 1 ? "ficha" : "fichas"} sin cerrar`} />
          </span>
        ) : null}
        <span style={{ ["--i" as string]: 2 }}>
          <ActionChip icon={Mic} href={next ? `/atenciones/${next.id}?dictar=1` : "/dictado"} label="Dictar por voz" />
        </span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="flex min-w-0 flex-col gap-6">
          {next ? (
            <Card className="animate-rise border-accent-strong/40 bg-gradient-to-br from-accent-soft to-surface">
              <p className="text-sm font-medium text-accent-strong">Tu próximo paciente</p>
              <div className="mt-3 flex flex-wrap items-center gap-4">
                <Avatar name={next.patientName} size={56} />
                <div className="min-w-0 flex-1">
                  <p className="font-display text-2xl font-bold text-ink">{next.patientName}</p>
                  <p className="text-sm text-ink-2">{chileTime(next.startAt)} a {chileTime(next.endAt)} · {next.boxName}{next.arrived ? " · ya llegó" : ""}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button icon={Stethoscope} onClick={() => window.location.assign(`/atenciones/${next.id}`)}>Atender</Button>
                  <Button variant="secondary" icon={Mic} onClick={() => window.location.assign(`/atenciones/${next.id}?dictar=1`)}>Atender y dictar</Button>
                </div>
              </div>
            </Card>
          ) : null}

          <Card padded={false} className="overflow-hidden animate-rise">
            <div className="px-5 pt-5">
              <CardHeader title="Mis pacientes de hoy" description={d.today.length ? `${d.seen} de ${d.today.length} atendidos` : undefined} />
            </div>
            {d.today.length === 0 ? (
              <EmptyState compact icon={CalendarDays} title="No tienes pacientes agendados hoy" description="Si alguien llega sin hora, la recepción lo agrega a tu agenda." />
            ) : (
              <List className="rounded-none border-x-0 border-b-0 shadow-none">
                {d.today.map((a, i) => {
                  const st = statusOf(a, now);
                  const open = a.status === "SCHEDULED" || a.status === "CONFIRMED";
                  return (
                    <ListRow
                      key={a.id}
                      index={i}
                      leading={<span className="w-12 shrink-0 font-display text-sm font-bold tabular-nums">{chileTime(a.startAt)}</span>}
                      title={a.patientName}
                      meta={a.boxName}
                      trailing={
                        <span className="flex items-center gap-2">
                          <Badge tone={st.tone} dot className="hidden sm:inline-flex">{st.label}</Badge>
                          {open ? <Button size="sm" variant="soft" onClick={() => window.location.assign(`/atenciones/${a.id}`)}>Atender</Button> : null}
                        </span>
                      }
                    />
                  );
                })}
              </List>
            )}
          </Card>
        </div>

        <Card id="fichas" className="h-fit animate-rise">
          <CardHeader title="Fichas sin cerrar" description="Atenciones de los últimos 30 días que no se terminaron." />
          {d.openRecords.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-success"><CheckCircle2 className="h-4 w-4" aria-hidden />Todas tus fichas están cerradas.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {d.openRecords.map((r) => (
                <li key={r.id} className="flex items-center gap-3 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.patientName}</span>
                    <span className="block text-xs text-ink-3">{chileShortDate(r.startedAt)}</span>
                  </span>
                  <Button size="sm" variant="secondary" onClick={() => window.location.assign(r.appointmentId ? `/atenciones/${r.appointmentId}` : "/atenciones")}>Continuar</Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
