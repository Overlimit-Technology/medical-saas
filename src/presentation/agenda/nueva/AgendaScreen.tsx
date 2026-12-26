"use client";

import OpenFromLink from "@/presentation/shell/OpenFromLink";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, DoorOpen, Hourglass, Link2, UsersRound, X } from "lucide-react";
import { Button, Card, Chip, EmptyState, ErrorState, IconButton, MoreMenu, Select, Skeleton, cn, useToast } from "@/presentation/ui";
import ChargePanel from "@/presentation/caja/ChargePanel";
import { refreshShell } from "@/presentation/shell/useShell";
import { useClinicEvents } from "@/presentation/recepcion/useClinicEvents";
import AppointmentForm, { type FormPrefill } from "./AppointmentForm";
import AppointmentPanel from "./AppointmentPanel";
import MonthGrid from "./MonthGrid";
import WaitlistPanel, { useWaitlistCount } from "./WaitlistPanel";
import GroupSessionPanel, { GroupSessionForm } from "./GroupSessionPanel";
import TimeGrid, { type Column } from "./TimeGrid";
import { useConfirm } from "@/presentation/common/dialogs";
import { readableDay, weekdayOf } from "@/lib/chileTime";
import { addDays, chileMinutes, dateOf, dayBounds, labelDay, labelMonth, labelWeekday, dayNumber, mondayOf, outsideOf, rangeFor, todayStr, toInstant, worksAt } from "./time";
import { STATUS_FILTERS, doctorName, patientName, visibleState, type AgendaAppointment, type AgendaContext, type AgendaEventBlock, type AgendaGroupSession, type AgendaView, type LaneMode } from "./types";

const VIEW_LABEL: Record<AgendaView, string> = { dia: "Día", semana: "Semana", mes: "Mes" };
const PREF_KEY = "zs-agenda-prefs";

/**
 * Agenda (rediseño, sesión 5): día en carriles por profesional o por box, semana y mes;
 * filtros visibles; huecos libres; quién está en box ahora; arrastrar para mover.
 */
export default function AgendaScreen() {
  const toast = useToast();
  const confirm = useConfirm();
  const [ctx, setCtx] = useState<AgendaContext | null>(null);
  const [ctxError, setCtxError] = useState(false);
  const [view, setView] = useState<AgendaView>("dia");
  const [date, setDate] = useState(todayStr());
  const datePicker = useRef<HTMLInputElement>(null);
  const [laneMode, setLaneMode] = useState<LaneMode>("profesional");
  const [doctorFilter, setDoctorFilter] = useState("");
  const [boxFilter, setBoxFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("todas");
  const [items, setItems] = useState<AgendaAppointment[]>([]);
  // Eventos de la clínica (terapias grupales, charlas...): ocupan su sala y a quien los dirige.
  const [events, setEvents] = useState<AgendaEventBlock[]>([]);
  const [groups, setGroups] = useState<AgendaGroupSession[]>([]);
  const [groupOpen, setGroupOpen] = useState<string | null>(null);
  const [groupFormOpen, setGroupFormOpen] = useState(false);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [showAbsent, setShowAbsent] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [openId, setOpenId] = useState<string | null>(null);
  // 1.5: /agenda?cita=ID&ver=fichas abre el panel directo en las fichas clínicas de la cita.
  const [openFichas, setOpenFichas] = useState(false);
  const [charging, setCharging] = useState<string | null>(null);
  const [waitlistOpen, setWaitlistOpen] = useState(false);
  const [form, setForm] = useState<{ open: boolean; prefill: FormPrefill | null; editing: AgendaAppointment | null }>({ open: false, prefill: null, editing: null });

  // Preferencias de vista (por navegador)
  useEffect(() => {
    try {
      const p = JSON.parse(window.localStorage.getItem(PREF_KEY) ?? "{}");
      if (p.view) setView(p.view);
      if (p.laneMode) setLaneMode(p.laneMode);
    } catch {}
  }, []);
  useEffect(() => {
    try {
      window.localStorage.setItem(PREF_KEY, JSON.stringify({ view, laneMode }));
    } catch {}
  }, [view, laneMode]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const loadCtx = useCallback(async () => {
    try {
      const res = await fetch("/api/agenda/contexto", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error();
      setCtx(json.data);
      setCtxError(false);
      const me = json.data.me as { id: string; role: string };
      if (me.role === "DOCTOR" && (json.data.doctors as { id: string }[]).some((d) => d.id === me.id)) {
        setDoctorFilter((current) => current || me.id);
      }
      // Abrir una cita desde un enlace (/agenda?cita=ID) o agendar para un paciente (/agenda?paciente=ID)
      const params = new URLSearchParams(window.location.search);
      const cita = params.get("cita");
      if (cita) {
        setOpenId(cita);
        setOpenFichas(params.get("ver") === "fichas");
      }
      const pacienteId = params.get("paciente");
      if (pacienteId && json.data.can.edit) {
        const r = await fetch(`/api/patients/${pacienteId}`, { cache: "no-store" });
        const pj = await r.json().catch(() => null);
        if (pj?.ok && pj.item) {
          const p = pj.item;
          const mins = Math.ceil(chileMinutes(new Date()) / 15) * 15;
          setForm({
            open: true,
            editing: null,
            prefill: { date: todayStr(), minutes: mins, patient: { id: p.id, firstName: p.firstName, lastName: p.lastName, run: p.run ?? "", phone: p.phone ?? null } },
          });
        }
        window.history.replaceState(null, "", "/agenda");
      }
    } catch {
      setCtxError(true);
    }
  }, []);

  const range = useMemo(() => rangeFor(view, date), [view, date]);

  // Solo vale la respuesta del último pedido: un refresco en tiempo real del día anterior no pisa el día nuevo.
  const loadSeq = useRef(0);
  const loadItems = useCallback(
    async (silent = false) => {
      const seq = ++loadSeq.current;
      if (!silent) setStatus("loading");
      try {
        const from = toInstant(range.from, 0).toISOString();
        const to = toInstant(range.to, 0).toISOString();
        const query = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
        const [res, eventsRes, groupsRes] = await Promise.all([
          fetch(`/api/appointments?${query}`, { cache: "no-store" }),
          fetch(`/api/events/agenda?${query}`, { cache: "no-store" }).catch(() => null),
          fetch(`/api/group-sessions?${query}`, { cache: "no-store" }).catch(() => null),
        ]);
        const json = await res.json();
        if (seq !== loadSeq.current) return;
        if (!res.ok || !json.ok) throw new Error();
        setItems(json.items ?? []);
        const eventsJson = eventsRes && eventsRes.ok ? await eventsRes.json().catch(() => null) : null;
        if (seq !== loadSeq.current) return;
        setEvents(eventsJson?.ok ? eventsJson.items ?? [] : []);
        const groupsJson = groupsRes && groupsRes.ok ? await groupsRes.json().catch(() => null) : null;
        if (seq !== loadSeq.current) return;
        setGroups(groupsJson?.ok ? groupsJson.items ?? [] : []);
        setStatus("ready");
      } catch {
        if (!silent && seq === loadSeq.current) setStatus("error");
      }
    },
    [range.from, range.to],
  );

  useEffect(() => {
    void loadCtx();
  }, [loadCtx]);
  useEffect(() => {
    void loadItems();
  }, [loadItems]);
  // PA16: cuántos esperan una hora para el día que se mira.
  const waitlist = useWaitlistCount(date, Boolean(ctx?.can.edit));
  // PA02: confirmaciones y cancelaciones del paciente (y cambios de otros puestos) aparecen sin recargar.
  useClinicEvents(["appointments", "waiting-room"], () => {
    void loadItems(true);
    void waitlist.reload();
  }, 60_000);

  // Si la cita abierta por enlace no está en la vista, saltar a su día.
  const opened = items.find((a) => a.id === openId) ?? null;
  useEffect(() => {
    if (!openId || opened || status !== "ready") return;
    fetch(`/api/appointments/${openId}`)
      .then((r) => r.json())
      .then((j) => {
        if (j.ok && j.item) {
          setView("dia");
          setDate(dateOf(j.item.startAt));
        }
      })
      .catch(() => undefined);
  }, [openId, opened, status]);

  // En la vista de un día manda el horario de ese día; en la semana, desde que abre el primero hasta que cierra el último.
  const { open: openMin, close: closeMin } = dayBounds(ctx, view === "dia" ? date : null);
  // Ampliar el horario si hay citas fuera de él (para no esconderlas).
  const bounds = useMemo(() => {
    let o = openMin;
    let c = closeMin;
    [...items, ...events].forEach((a) => {
      o = Math.min(o, Math.floor(chileMinutes(a.startAt) / 60) * 60);
      c = Math.max(c, Math.ceil(chileMinutes(a.endAt) / 60) * 60);
    });
    return { open: o, close: Math.min(c, 24 * 60) };
  }, [items, events, openMin, closeMin]);
  const dayEvents = (d: string) => events.filter((e) => dateOf(e.startAt) === d);

  const statusMatch = STATUS_FILTERS.find((f) => f.key === statusFilter) ?? STATUS_FILTERS[0];
  const filtered = items.filter((a) => (!doctorFilter || a.doctorId === doctorFilter) && (!boxFilter || a.boxId === boxFilter));
  const visible = filtered.filter(statusMatch.match);
  // PA17: los inscritos de una sesión grupal se dibujan dentro del bloque de la sesión, no como citas sueltas.
  const dayItems = (d: string) => visible.filter((a) => dateOf(a.startAt) === d && !a.groupSessionId);
  const dayGroups = (d: string) => groups.filter((g) => dateOf(g.startAt) === d && (!doctorFilter || g.doctorId === doctorFilter) && (!boxFilter || g.boxId === boxFilter));
  const counts = Object.fromEntries(
    STATUS_FILTERS.map((f) => [f.key, filtered.filter((a) => (view === "dia" ? dateOf(a.startAt) === date : true) && f.match(a)).length]),
  );

  const today = todayStr();
  const inAttention = items.filter((a) => visibleState(a, now).key === "IN_ATTENTION");

  // Quien no atiende ese día y no tiene nada agendado no ocupa una columna: se nombra arriba.
  const isAbsent = (id: string) => {
    const hours = ctx?.doctors.find((d) => d.id === id)?.hours;
    return Boolean(hours && ctx?.week?.[weekdayOf(date)] && !worksAt(ctx, hours, date).length);
  };
  const absent = view === "dia" && laneMode === "profesional" && !doctorFilter && ctx ? ctx.doctors.filter((d) => isAbsent(d.id) && !items.some((a) => a.doctorId === d.id && dateOf(a.startAt) === date && a.status !== "CANCELLED") && !dayGroups(date).some((g) => g.doctorId === d.id)) : [];

  const columns: Column[] = useMemo(() => {
    if (!ctx) return [];
    const closedOn = (d: string) => (ctx.closedDays ?? []).find((c) => c.date === d);
    const closedToday = closedOn(date)?.name;
    // Lo que queda fuera del horario de alguien, para apagarlo en la grilla.
    const offOf = (doctorId: string, d: string) => {
      const hours = ctx.doctors.find((x) => x.id === doctorId)?.hours;
      return hours ? outsideOf(worksAt(ctx, hours, d), 0, 24 * 60) : undefined;
    };
    if (view === "semana") {
      const mon = mondayOf(date);
      const hasAnything = (d: string) => dayItems(d).length + dayEvents(d).length + dayGroups(d).length > 0;
      const days = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
      // El día que la clínica nunca abre no ocupa espacio, salvo que tenga algo.
      return days.filter((d) => closedOn(d)?.kind !== "weekday" || hasAnything(d)).map((d) => {
        const evs = dayEvents(d).filter((e) => (!doctorFilter || e.hostId === doctorFilter) && (!boxFilter || e.boxId === boxFilter));
        const closedName = closedOn(d)?.name;
        return { id: `dia:${d}`, title: `${labelWeekday(d)} ${dayNumber(d)}`, subtitle: closedName, date: d, items: dayItems(d), events: evs, groups: dayGroups(d), blockedLabel: closedName, off: doctorFilter ? offOf(doctorFilter, d) : undefined };
      });
    }
    const list = dayItems(date);
    const evsToday = dayEvents(date);
    if (laneMode === "recurso" && (ctx.resources ?? []).length) {
      // PA11: una columna por sala o equipo con las citas que lo reservan.
      return (ctx.resources ?? []).map((r) => {
        const uses = list.filter((a) => (a.resources ?? []).some((x) => x.id === r.id));
        const down = r.status === "MAINTENANCE" ? "En mantención" : undefined;
        return {
          id: `res:${r.id}`,
          title: r.name,
          subtitle: closedToday ?? down ?? `${r.kind === "ROOM" ? "Sala" : "Equipo"} · ${uses.filter((a) => a.status !== "CANCELLED").length} citas`,
          date,
          items: uses,
          events: [],
          groups: [],
          blockedLabel: closedToday ?? down,
        };
      });
    }
    // Citas de alguien que salió del equipo, o de un box que se quitó: van primero para que no se pierdan.
    const gone = (kind: "doc" | "box", known: { id: string }[], idOf: (x: { doctorId: string; boxId: string }) => string, nameOf: (a: AgendaAppointment) => string): Column[] => {
      const groupsToday = dayGroups(date);
      const names = new Map<string, string>();
      for (const a of list) if (a.status !== "CANCELLED" && !known.some((k) => k.id === idOf(a))) names.set(idOf(a), nameOf(a));
      for (const g of groupsToday) if (!known.some((k) => k.id === idOf(g)) && !names.has(idOf(g))) names.set(idOf(g), kind === "doc" ? g.doctorName : g.boxName);
      return Array.from(names, ([id, title]) => {
        const items = list.filter((a) => idOf(a) === id);
        const pending = items.filter((a) => new Date(a.startAt) > now && (a.status === "SCHEDULED" || a.status === "CONFIRMED")).length;
        const label = kind === "doc" ? "Ya no está en el equipo" : "Este box ya no se usa";
        return { id: `${kind}:${id}`, title, subtitle: pending ? `${pending === 1 ? "1 cita" : `${pending} citas`} por reasignar` : label, date, items, events: [], groups: groupsToday.filter((g) => idOf(g) === id), blockedLabel: label, gone: true };
      });
    };
    if (laneMode === "box") {
      const lanes = ctx.boxes
        .filter((b) => !boxFilter || b.id === boxFilter)
        .map((b) => ({
          id: `box:${b.id}`,
          title: b.name,
          subtitle: b.maintenance ? "En mantención" : `${list.filter((a) => a.boxId === b.id && a.status !== "CANCELLED").length} citas`,
          date,
          items: list.filter((a) => a.boxId === b.id),
          events: evsToday.filter((e) => e.boxId === b.id),
          groups: dayGroups(date).filter((g) => g.boxId === b.id),
          blockedLabel: closedToday ?? (b.maintenance ? "En mantención" : undefined),
        }));
      return boxFilter ? lanes : [...gone("box", ctx.boxes, (x) => x.boxId, (a) => a.box.name), ...lanes];
    }
    const onVacation = (userId: string) => (ctx.vacations ?? []).some((v) => v.userId === userId && v.startDate <= date && v.endDate >= date);
    const lanes = ctx.doctors
      .filter((d) => (doctorFilter ? d.id === doctorFilter : showAbsent || !absent.some((x) => x.id === d.id)))
      .map((d) => ({
        id: `doc:${d.id}`,
        title: d.name,
        subtitle: closedToday ?? (onVacation(d.id) ? "De vacaciones" : d.profession ?? `${list.filter((a) => a.doctorId === d.id && a.status !== "CANCELLED").length} citas`),
        date,
        items: list.filter((a) => a.doctorId === d.id),
        events: evsToday.filter((e) => e.hostId === d.id),
        groups: dayGroups(date).filter((g) => g.doctorId === d.id),
        blockedLabel: closedToday ?? (onVacation(d.id) ? "De vacaciones" : isAbsent(d.id) ? "No atiende este día" : undefined),
        off: offOf(d.id, date),
      }));
    // Quien atiende solo ve lo suyo: para esa persona, los demás no «salieron del equipo».
    return doctorFilter || ctx.me.role === "DOCTOR" ? lanes : [...gone("doc", ctx.doctors, (x) => x.doctorId, doctorName), ...lanes];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx, view, date, laneMode, doctorFilter, boxFilter, items, events, groups, statusFilter, showAbsent]);

  const move = (dir: -1 | 1) => {
    if (view === "dia") setDate(addDays(date, dir));
    else if (view === "semana") setDate(addDays(date, 7 * dir));
    else {
      const [y, m] = date.split("-").map(Number);
      const d = new Date(Date.UTC(y, m - 1 + dir, 1));
      setDate(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`);
    }
  };

  const title = view === "dia" ? labelDay(date) : view === "semana" ? `Semana del ${dayNumber(mondayOf(date))} de ${labelMonth(mondayOf(date)).split(" ")[0].toLowerCase()}` : labelMonth(date);

  // En un notebook la fecha va corta: así «Agendar» no se cae a otra fila.
  const shortDay = (d: string) => readableDay(d, d);
  const shortTitle = view === "dia" ? `${labelDay(date).slice(0, 3)} ${shortDay(date)}` : view === "semana" ? `Semana del ${shortDay(mondayOf(date))}` : title;

  const openNew = () => setForm({ open: true, prefill: { date: view === "dia" ? date : today, minutes: Math.max(openMin, Math.ceil(chileMinutes(now) / 15) * 15) }, editing: null });
  const reload = () => {
    void loadItems(true);
    refreshShell();
  };

  /** F-017: arrastrar el bloque de una sesión grupal mueve la sesión y las citas de sus inscritos. */
  const onMoveGroup = async (g: AgendaGroupSession, col: Column, startMin: number) => {
    if (col.gone && !col.groups?.includes(g)) return void toast({ tone: "error", message: `${col.title}: ${col.blockedLabel?.toLowerCase()}. Elige otra columna.` });
    const dur = chileMinutes(g.endAt) - chileMinutes(g.startAt);
    const body: { startAt: string; endAt: string; doctorId?: string; boxId?: string } = {
      startAt: toInstant(col.date, startMin).toISOString(),
      endAt: toInstant(col.date, startMin + dur).toISOString(),
    };
    if (col.id.startsWith("doc:")) body.doctorId = col.id.slice(4);
    if (col.id.startsWith("box:")) body.boxId = col.id.slice(4);
    const enrolled = g.participants.filter((p) => p.status === "SCHEDULED" || p.status === "CONFIRMED").length;
    const hm = `${String(Math.floor(startMin / 60)).padStart(2, "0")}:${String(startMin % 60).padStart(2, "0")}`;
    if (enrolled > 0) {
      const yes = await confirm({
        title: `¿Mover «${g.title}» a las ${hm}?`,
        message: `También se mueven las citas de ${enrolled === 1 ? "1 inscrito" : `${enrolled} inscritos`} y se les vuelve a enviar el recordatorio con la hora nueva.`,
        confirmLabel: "Mover sesión",
      });
      if (!yes) return;
    }
    const before = { startAt: g.startAt, endAt: g.endAt, doctorId: g.doctorId, boxId: g.boxId };
    try {
      const res = await fetch(`/api/group-sessions/${g.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "ese horario no está disponible");
      toast({
        tone: "success",
        message: `«${g.title}» movida a las ${hm}.`,
        action: {
          label: "Deshacer",
          onClick: async () => {
            await fetch(`/api/group-sessions/${g.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(before) });
            reload();
          },
        },
      });
      reload();
    } catch (e) {
      toast({ tone: "error", message: `No se movió: ${e instanceof Error ? e.message : "ese horario no está disponible"}`, durationMs: 7000 });
    }
  };

  const onMove = async (a: AgendaAppointment, col: Column, startMin: number) => {
    if (col.gone && !col.items.includes(a)) return void toast({ tone: "error", message: `${col.title}: ${col.blockedLabel?.toLowerCase()}. Elige otra columna.` });
    const dur = chileMinutes(a.endAt) - chileMinutes(a.startAt);
    const targetDate = col.date;
    const body: { startAt: string; endAt: string; doctorId?: string; boxId?: string; isOverbook?: boolean } = {
      startAt: toInstant(targetDate, startMin).toISOString(),
      endAt: toInstant(targetDate, startMin + dur).toISOString(),
    };
    // Un sobrecupo puede seguir encima de otra cita al arrastrarlo.
    if (a.isOverbook) body.isOverbook = true;
    if (col.id.startsWith("doc:")) body.doctorId = col.id.slice(4);
    if (col.id.startsWith("box:")) body.boxId = col.id.slice(4);
    const before = { startAt: a.startAt, endAt: a.endAt, doctorId: a.doctorId, boxId: a.boxId };
    // Mover en pantalla al tiro; si la API dice que choca, vuelve a su lugar.
    setItems((list) => list.map((x) => (x.id === a.id ? { ...x, startAt: body.startAt, endAt: body.endAt, doctorId: body.doctorId ?? x.doctorId, boxId: body.boxId ?? x.boxId } : x)));
    try {
      const res = await fetch(`/api/appointments/${a.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => null);
      if (res.status === 409) throw new Error(/vacaciones/i.test(json?.error ?? "") ? String(json.error).replace(/^Conflicto: /, "") : "ese horario choca con otra cita del profesional, del box o del paciente");
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo mover.");
      toast({
        tone: "success",
        message: `${patientName(a)} movida a las ${String(Math.floor(startMin / 60)).padStart(2, "0")}:${String(startMin % 60).padStart(2, "0")}.`,
        action: {
          label: "Deshacer",
          onClick: async () => {
            await fetch(`/api/appointments/${a.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(before) });
            reload();
          },
        },
      });
      reload();
    } catch (e) {
      setItems((list) => list.map((x) => (x.id === a.id ? a : x)));
      toast({ tone: "error", message: `No se movió: ${e instanceof Error ? e.message : "ese horario no está disponible"}`, durationMs: 7000 });
    }
  };

  if (ctxError) {
    return (
      <Card>
        <ErrorState title="No pudimos abrir la agenda" onRetry={() => void loadCtx()} />
      </Card>
    );
  }

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-3">
      {/* Todo en una fila: así la grilla empieza arriba y se ve el día completo. */}
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 max-sm:gap-x-1.5">
        <h1 className="mr-1 font-display text-[30px] font-bold leading-[1.12] tracking-[-1px] text-ink max-sm:sr-only">{ctx?.me.role === "DOCTOR" ? "Mi agenda" : "Agenda"}</h1>
        <div className="flex items-center gap-1">
          <IconButton icon={ChevronLeft} label="Anterior" variant="secondary" size="sm" onClick={() => move(-1)} />
          <Button size="sm" variant="secondary" onClick={() => setDate(today)}>Hoy</Button>
          <IconButton icon={ChevronRight} label="Siguiente" variant="secondary" size="sm" onClick={() => move(1)} />
        </div>
        {/* QA sesión 10: tocar la fecha abre un calendario para saltar a cualquier día. */}
        <div className="relative">
          <h2 className="font-display text-lg font-bold text-ink">
            <button
              type="button"
              onClick={() => {
                const el = datePicker.current;
                if (!el) return;
                try {
                  el.showPicker();
                } catch {
                  el.focus();
                }
              }}
              className="inline-flex items-center gap-2 rounded-full px-2 py-1 hover:bg-surface-2"
              title="Elegir otra fecha"
            >
              <span className="2xl:hidden">{shortTitle}</span>
              <span className="max-2xl:hidden">{title}</span>
              <CalendarDays className="h-4 w-4 text-ink-3" aria-hidden />
              <span className="sr-only">(elegir otra fecha)</span>
            </button>
          </h2>
          <input
            ref={datePicker}
            type="date"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="pointer-events-none absolute bottom-0 left-2 h-px w-px opacity-0"
            tabIndex={-1}
            aria-hidden
          />
        </div>
        <div className="ml-auto flex rounded-full border border-line bg-surface p-1 max-sm:ml-0" role="tablist" aria-label="Vista">
          {(Object.keys(VIEW_LABEL) as AgendaView[]).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn("h-8 rounded-full px-4 text-sm font-medium transition-colors", view === v ? "bg-accent-strong text-white dark:text-canvas" : "text-ink-2 hover:text-ink")}
            >
              {VIEW_LABEL[v]}
            </button>
          ))}
        </div>
        <MoreMenu
          label="Más"
          className="max-sm:ml-auto"
          count={ctx?.can.edit ? waitlist.count ?? 0 : 0}
          items={
            ctx?.can.edit
              ? [
                  { label: "Lista de espera", description: "Pacientes que quieren una hora antes", icon: Hourglass, badge: waitlist.count ?? 0, onClick: () => setWaitlistOpen(true) },
                  { label: "Sesión grupal", description: "Un horario con cupo para varios pacientes", icon: UsersRound, onClick: () => setGroupFormOpen(true) },
                  { label: "Enlace para reservar", description: "Sirve una sola vez: se lo mandas a una persona", icon: Link2, href: "/crm/captacion?nuevo=reserva-uso" },
                ]
              : []
          }
        >
          {view !== "mes" ? (
            <div>
              <p className="mb-2 text-xs font-semibold text-ink-2">Mostrar</p>
              <div className="flex flex-wrap gap-1.5">
                {STATUS_FILTERS.map((f) => (
                  <Chip key={f.key} label={f.label} count={status === "ready" ? counts[f.key] : undefined} selected={statusFilter === f.key} onClick={() => setStatusFilter(f.key)} />
                ))}
              </div>
            </div>
          ) : null}
          {ctx && ctx.boxes.length > 1 ? (
            <Select size="sm" ariaLabel="Box" value={boxFilter} onChange={setBoxFilter} options={[{ value: "", label: "Todos los boxes" }, ...ctx.boxes.map((b) => ({ value: b.id, label: b.name }))]} />
          ) : null}
          {view === "dia" ? (
            <div>
              <p className="mb-2 text-xs font-semibold text-ink-2">Una columna por</p>
              <div className="flex rounded-full border border-line bg-surface p-1" role="group" aria-label="Una columna por">
                {((ctx?.resources ?? []).length ? ["profesional", "box", "recurso"] : ["profesional", "box"]).map((m) => (
                  <button key={m} type="button" aria-pressed={laneMode === m} onClick={() => setLaneMode(m as LaneMode)} className={cn("h-8 flex-1 rounded-full px-2 text-xs font-semibold", laneMode === m ? "bg-accent-strong text-white dark:text-canvas" : "text-ink-2 hover:text-ink")}>
                    {m === "recurso" ? "Sala o equipo" : m === "box" ? "Box" : "Profesional"}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </MoreMenu>
        {ctx?.can.edit ? (
          <>
            <OpenFromLink onOpen={openNew} />
            <Button icon={CalendarPlus} onClick={openNew} className="max-sm:fixed max-sm:bottom-5 max-sm:right-4 max-sm:z-30 max-sm:shadow-[0_14px_32px_-8px_rgba(13,27,42,.45)]">
              Agendar
            </Button>
          </>
        ) : null}
      </header>

      {ctx && ctx.doctors.length > 1 ? (
        <DoctorTabs ctx={ctx} value={doctorFilter} onChange={setDoctorFilter} items={items} />
      ) : null}

      {/* Un filtro puesto siempre se ve: si no, parece que faltan citas. */}
      {boxFilter || (view !== "mes" && statusFilter !== "todas") ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink-2" role="status">
          Mostrando solo:
          {boxFilter ? <FilterTag label={ctx?.boxes.find((b) => b.id === boxFilter)?.name ?? "Un box"} onRemove={() => setBoxFilter("")} /> : null}
          {view !== "mes" && statusFilter !== "todas" ? <FilterTag label={`${statusMatch.label} (${counts[statusMatch.key] ?? 0})`} onRemove={() => setStatusFilter("todas")} /> : null}
        </div>
      ) : null}

      {ctx?.can.edit && ctx.closedConflicts?.length ? (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-950" role="status">
          <CalendarDays className="h-4 w-4" aria-hidden />
          <span className="font-semibold">
            {ctx.closedConflicts.length === 1 ? "1 cita quedó en un día cerrado:" : `${ctx.closedConflicts.length} citas quedaron en días cerrados:`}
          </span>
          {ctx.closedConflicts.slice(0, 3).map((a) => (
            <button key={a.id} type="button" onClick={() => setOpenId(a.id)} className="rounded-full bg-surface px-2.5 py-0.5 text-ink hover:underline" title={a.closedName}>
              {labelDay(dateOf(a.startAt))} · {a.patientName}
            </button>
          ))}
          {ctx.closedConflicts.length > 3 ? <Link href="/configuracion/horario?ver=citas" className="font-medium underline">Ver todas</Link> : null}
        </div>
      ) : null}

      {view === "dia" && date === today && inAttention.length ? (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-accent-strong/30 bg-accent-soft px-4 py-2.5 text-sm" role="status">
          <DoorOpen className="h-4 w-4 text-accent-strong" aria-hidden />
          <span className="font-semibold text-accent-strong">En atención ahora:</span>
          {inAttention.map((a) => (
            <button key={a.id} type="button" onClick={() => setOpenId(a.id)} className="rounded-full bg-surface px-2.5 py-0.5 text-ink hover:underline">
              {patientName(a)} · {a.box.name}
            </button>
          ))}
        </div>
      ) : null}

      {absent.length ? (
        <p className="flex flex-wrap items-center gap-x-2 px-1 text-sm text-ink-2">
          <span>
            {date === today ? "Hoy" : "Este día"} no {absent.length === 1 ? "atiende" : "atienden"}
            <span className={absent.length > 1 ? "max-sm:hidden" : undefined}>: {absent.map((d) => d.name).join(", ")}.</span>
            {absent.length > 1 ? <span className="sm:hidden"> {absent.length} profesionales.</span> : null}
          </span>
          <button type="button" onClick={() => setShowAbsent(!showAbsent)} className="font-semibold text-accent-strong hover:underline">
            {showAbsent ? "Esconder" : "Mostrar igual"}
          </button>
        </p>
      ) : null}

      {!ctx || status === "loading" ? (
        <Skeleton className="h-[520px] rounded-2xl" />
      ) : status === "error" ? (
        <Card><ErrorState title="No pudimos cargar las citas" onRetry={() => void loadItems()} /></Card>
      ) : ctx.doctors.length === 0 || ctx.boxes.length === 0 ? (
        <Card>
          <EmptyState
            icon={CalendarDays}
            title={ctx.boxes.length === 0 ? "La sede todavía no tiene boxes" : "La sede todavía no tiene profesionales"}
            description="Para agendar se necesita al menos un profesional y un box. El administrador los agrega en Equipo y en Configuración."
          />
        </Card>
      ) : view === "mes" ? (
        <MonthGrid gridStart={range.from} month={date} todayStr={today} items={filtered} onPickDay={(d) => { setDate(d); setView("dia"); }} />
      ) : (
        <>
          <TimeGrid
            columns={columns}
            open={bounds.open}
            close={bounds.close}
            now={now}
            todayStr={today}
            canEdit={ctx.can.edit}
            showGaps={statusFilter === "todas"}
            columnWidth={view === "semana" ? 136 : 200}
            onOpen={(a) => setOpenId(a.id)}
            onOpenGroup={(id) => setGroupOpen(id)}
            onMoveGroup={(g, col, start) => void onMoveGroup(g, col, start)}
            onCreate={(col, minutes) =>
              setForm({
                open: true,
                editing: null,
                prefill: { date: col.date, minutes, doctorId: col.id.startsWith("doc:") ? col.id.slice(4) : doctorFilter || undefined, boxId: col.id.startsWith("box:") ? col.id.slice(4) : boxFilter || undefined },
              })
            }
            onMove={onMove}
          />
          {visible.length === 0 ? (
            <p className="text-center text-sm text-ink-2">
              {statusFilter === "todas" ? (view === "dia" ? "No hay citas este día." : "No hay citas esta semana.") : `No hay citas "${statusMatch.label.toLowerCase()}" en esta vista.`}
              {ctx.can.edit && statusFilter === "todas" ? " Toca un espacio libre para agendar." : ""}
            </p>
          ) : ctx.can.edit ? (
            <p className="px-1 text-[13px] text-ink-3">Toca una cita para confirmarla, cobrarla o cambiarla. También puedes arrastrarla a otra hora.</p>
          ) : null}
        </>
      )}

      {ctx ? (
        <AppointmentPanel
          appointment={opened}
          ctx={ctx}
          now={now}
          initialMode={openFichas ? "fichas" : "acciones"}
          onClose={() => {
            setOpenId(null);
            setOpenFichas(false);
            if (window.location.search.includes("cita=")) window.history.replaceState(null, "", "/agenda");
          }}
          onChanged={reload}
          onCharge={(id) => setCharging(id)}
          onEdit={(a) => {
            setOpenId(null);
            setForm({ open: true, prefill: null, editing: a });
          }}
        />
      ) : null}
      {ctx ? (
        <AppointmentForm
          open={form.open}
          ctx={ctx}
          prefill={form.prefill}
          editing={form.editing}
          onClose={() => setForm({ open: false, prefill: null, editing: null })}
          onSaved={(message, undo) => {
            setForm({ open: false, prefill: null, editing: null });
            toast({ tone: "success", message, action: undo ? { label: "Deshacer", onClick: async () => { await undo(); reload(); } } : undefined });
            reload();
          }}
        />
      ) : null}
      <ChargePanel appointmentId={charging} onClose={() => setCharging(null)} onCharged={reload} />
      {ctx ? (
        <GroupSessionPanel
          session={groups.find((g) => g.id === groupOpen) ?? null}
          ctx={ctx}
          onClose={() => setGroupOpen(null)}
          onChanged={reload}
          onOpenAppointment={(id) => {
            setGroupOpen(null);
            setOpenId(id);
          }}
        />
      ) : null}
      {ctx?.can.edit ? (
        <GroupSessionForm
          open={groupFormOpen}
          ctx={ctx}
          defaultDate={view === "dia" ? date : today}
          onClose={() => setGroupFormOpen(false)}
          onCreated={(id, day) => {
            setGroupFormOpen(false);
            if (view === "dia" && day !== date) setDate(day);
            reload();
            setGroupOpen(id);
          }}
        />
      ) : null}
      {ctx?.can.edit ? (
        <WaitlistPanel open={waitlistOpen} onClose={() => setWaitlistOpen(false)} date={date} doctors={ctx.doctors} onChanged={() => void waitlist.reload()} />
      ) : null}
    </div>
  );
}

/**
 * Pestañas de profesionales: "Todos" y una por profesional, con su profesión y cuántas citas
 * tiene en el rango visible. El profesional que entra ve primero la suya ("Mi agenda").
 */
function DoctorTabs({
  ctx,
  value,
  onChange,
  items,
}: {
  ctx: AgendaContext;
  value: string;
  onChange: (id: string) => void;
  items: AgendaAppointment[];
}) {
  const counts = new Map<string, number>();
  for (const a of items) if (a.status !== "CANCELLED") counts.set(a.doctorId, (counts.get(a.doctorId) ?? 0) + 1);
  const total = Array.from(counts.values()).reduce((x, y) => x + y, 0);
  const me = ctx.me.role === "DOCTOR" ? ctx.me.id : null;
  const doctors = me ? [...ctx.doctors].sort((x, y) => (x.id === me ? -1 : y.id === me ? 1 : 0)) : ctx.doctors;
  const tabs = [{ id: "", name: "Todos", profession: null as string | null }, ...doctors];

  return (
    <div role="tablist" aria-label="Profesionales" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
      {tabs.map((d) => {
        const active = value === d.id;
        const count = d.id ? counts.get(d.id) ?? 0 : total;
        const label = d.id && d.id === me ? "Mi agenda" : d.name;
        const initials = d.id ? d.name.split(/\s+/).filter((w) => /^[A-ZÁÉÍÓÚÑ]/i.test(w) && !/^(dr|dra)\.?$/i.test(w)).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") : "";
        return (
          <button
            key={d.id || "todos"}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(d.id)}
            className={cn(
              "flex shrink-0 items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-3.5 text-left transition",
              active ? "border-accent bg-accent-soft text-ink shadow-sm" : "border-line bg-surface text-ink-2 hover:border-accent/60 hover:text-ink",
            )}
          >
            <span
              className={cn(
                "grid h-7 min-w-7 place-items-center rounded-full px-1 text-[11px] font-bold",
                active ? "bg-accent text-on-accent" : "bg-surface-2 text-ink-2",
              )}
              aria-hidden
            >
              {d.id ? initials || "·" : count}
            </span>
            <span className="min-w-0">
              <span className="block max-w-[180px] truncate text-sm font-semibold leading-tight">{label}</span>
              <span className="block text-[11px] leading-tight text-ink-3">
                {d.id ? `${d.profession ? `${d.profession} · ` : ""}${count} cita${count === 1 ? "" : "s"}` : "Todo el equipo"}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function FilterTag({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <button type="button" onClick={onRemove} aria-label={`Quitar filtro ${label}`} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent-soft px-3 text-sm font-semibold text-accent-strong hover:bg-accent hover:text-white">
      {label}
      <X className="h-3.5 w-3.5" aria-hidden />
    </button>
  );
}
