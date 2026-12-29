"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { CalendarHeart, Plus, UsersRound, Video } from "lucide-react";
import { cn } from "@/presentation/ui";
import { freeGaps, placeOverlaps } from "./layout";
import { chileMinutes, hhmm } from "./time";
import { patientName, visibleState, type AgendaAppointment, type AgendaEventBlock, type AgendaGroupSession, type VisibleState } from "./types";

export type Column = {
  id: string;
  title: string;
  subtitle?: string;
  items: AgendaAppointment[];
  date: string;
  blockedLabel?: string;
  /** Profesional o box que ya no está: sus citas siguen a la vista para pasarlas a otra columna. */
  gone?: boolean;
  /** Eventos de la clínica que ocupan este carril (su sala o quien lo dirige). */
  events?: AgendaEventBlock[];
  /** PA17: sesiones grupales de este carril (un bloque con sus inscritos). */
  groups?: AgendaGroupSession[];
  /** Horas en que ese profesional no atiende (en minutos del día): se ven apagadas y no se ofrecen como libres. */
  off?: Array<[number, number]>;
};

const SNAP = 15;
const HEAD = 56; // alto de la fila con los nombres

/** Alto libre bajo la grilla: en computador, el día se acomoda ahí y no hay que bajar. En celular baja la página entera. */
function useRoom(ref: RefObject<HTMLDivElement | null>) {
  const [room, setRoom] = useState<number | null>(null);
  useLayoutEffect(() => {
    const main = ref.current?.closest("main");
    if (!main) return;
    const measure = () => {
      const el = ref.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
      setRoom(window.innerWidth >= 768 && main.clientHeight >= 520 ? Math.max(380, Math.round(main.clientHeight - top - 56)) : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    if (ref.current?.parentElement) observer.observe(ref.current.parentElement);
    return () => observer.disconnect();
  }, [ref]);
  return room;
}

/** Pixeles por minuto: los justos para ver el día completo, sin que la cita más corta deje de leerse. */
function scaleFor(columns: Column[], minutes: number, room: number | null) {
  const shortest = Math.min(30, ...columns.flatMap((c) => c.items.map((a) => Math.max(10, chileMinutes(a.endAt) - chileMinutes(a.startAt)))));
  const least = Math.max(0.9, 23 / shortest);
  return room ? Math.max(least, Math.min(1.6, (room - HEAD - 2) / minutes)) : Math.max(1.2, least);
}

const TONE_BLOCK: Record<VisibleState["key"], string> = {
  SCHEDULED: "border-l-warning bg-warning-soft/70",
  CONFIRMED: "border-l-success bg-success-soft/70",
  WAITING: "border-l-accent-strong bg-accent-soft",
  CALLED: "border-l-accent-strong bg-accent-soft",
  IN_ATTENTION: "border-l-accent-strong bg-accent-soft ring-2 ring-accent-strong/60",
  LATE: "border-l-warning bg-warning-soft",
  UNCLOSED: "border-l-warning bg-warning-soft",
  COMPLETED: "border-l-ink-3 bg-surface-2 opacity-90",
  NO_SHOW: "border-l-danger bg-danger-soft/70",
  CANCELLED: "border-l-ink-3 bg-surface-2 opacity-90 line-through",
};

/**
 * Grilla de horas con columnas (profesionales, boxes o días). Clic en una cita la abre;
 * clic en un hueco libre agenda ahí; arrastrar mueve la cita (de 15 en 15 min y entre columnas).
 */
export default function TimeGrid({
  columns,
  open,
  close,
  now,
  todayStr,
  canEdit,
  showGaps,
  onOpen,
  onCreate,
  onMove,
  onOpenGroup,
  onMoveGroup,
  columnWidth: minWidth = 220,
}: {
  columns: Column[];
  open: number;
  close: number;
  now: Date;
  todayStr: string;
  canEdit: boolean;
  showGaps: boolean;
  onOpen: (a: AgendaAppointment) => void;
  onCreate: (col: Column, minutes: number) => void;
  onMove: (a: AgendaAppointment, col: Column, startMinutes: number) => void;
  /** PA17: abrir el panel de una sesión grupal. */
  onOpenGroup?: (id: string) => void;
  /** F-017: arrastrar el bloque de una sesión grupal (mueve las citas de todos sus inscritos). */
  onMoveGroup?: (g: AgendaGroupSession, col: Column, startMinutes: number) => void;
  /** Ancho mínimo de cada columna: si sobra espacio, crecen. */
  columnWidth?: number;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const room = useRoom(boxRef);
  const PPM = scaleFor(columns, close - open, room);
  const height = (close - open) * PPM;
  const hours: number[] = [];
  for (let m = Math.ceil(open / 60) * 60; m <= close; m += 60) hours.push(m);
  const nowMin = chileMinutes(now);
  const colRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [drag, setDrag] = useState<{ id: string; dy: number; colIndex: number; moved: boolean } | null>(null);
  const dragStart = useRef<{ x: number; y: number; colIndex: number } | null>(null);
  const justDragged = useRef(false);
  const widthOf = (i: number) => colRefs.current[i]?.offsetWidth ?? minWidth;
  const shift = (from: number, to: number) => (colRefs.current[to]?.getBoundingClientRect().left ?? 0) - (colRefs.current[from]?.getBoundingClientRect().left ?? 0);

  // Si el día no cabe entero, parte donde importa: la hora de ahora, o la primera cita.
  const first = Math.min(...columns.flatMap((c) => c.items.map((a) => chileMinutes(a.startAt))), close);
  const target = columns.some((c) => c.date === todayStr) && nowMin > open && nowMin < close ? nowMin - 60 : first < close ? first - 15 : open;
  const view = `${columns.length}:${columns[0]?.date ?? ""}:${room ? 1 : 0}`;
  useEffect(() => {
    if (room) boxRef.current?.scrollTo({ top: Math.max(0, (target - open) * PPM) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const colIndexAt = (clientX: number, fallback: number) => {
    const i = colRefs.current.findIndex((el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return clientX >= r.left && clientX <= r.right;
    });
    return i >= 0 ? i : fallback;
  };

  return (
    <div ref={boxRef} className="overflow-auto overscroll-x-contain zs-glass rounded-[24px]" style={room ? { maxHeight: room } : undefined}>
      <div className="flex min-w-max">
        <div className="sticky left-0 z-[7] w-14 shrink-0 border-r border-line bg-surface">
          <div className="sticky top-0 z-[1] h-14 border-b border-line bg-surface" />
          <div className="relative" style={{ height }}>
            {hours.map((m) => (
              <span key={m} className={cn("absolute right-2 text-xs tabular-nums text-ink-3", m === open ? "translate-y-0.5" : "-translate-y-1/2")} style={{ top: (m - open) * PPM }}>
                {hhmm(m)}
              </span>
            ))}
          </div>
        </div>

        {columns.map((col, ci) => {
          const isToday = col.date === todayStr;
          const placed = placeOverlaps(col.items);
          const eventBlocks = [
            ...(col.events ?? []).map((e) => ({ e, start: chileMinutes(e.startAt), end: Math.max(chileMinutes(e.endAt), chileMinutes(e.startAt) + 15) })),
          ];
          const groupBlocks = (col.groups ?? []).map((g) => ({ g, start: chileMinutes(g.startAt), end: Math.max(chileMinutes(g.endAt), chileMinutes(g.startAt) + 15) }));
          const gaps =
            showGaps && canEdit && !col.blockedLabel
              ? freeGaps(col.items, open, close, isToday ? nowMin : col.date < todayStr ? close : open, 30, [...[...eventBlocks, ...groupBlocks].map((b) => [b.start, b.end] as const), ...(col.off ?? [])])
              : [];
          return (
            <div key={col.id} className="shrink-0 grow border-r border-line last:border-r-0" style={{ flexBasis: minWidth }}>
              <div className={cn("sticky top-0 z-[6] flex h-14 flex-col justify-center border-b border-line bg-surface px-3", isToday && columns.length === 7 && "bg-accent-soft")}>
                <p className="truncate text-sm font-semibold text-ink">{col.title}</p>
                {col.subtitle ? <p className="truncate text-xs text-ink-3">{col.subtitle}</p> : null}
              </div>
              <div
                ref={(el) => { colRefs.current[ci] = el; }}
                className="relative"
                style={{ height, backgroundImage: `repeating-linear-gradient(to bottom, rgb(var(--rd-line) / 0.7) 0, rgb(var(--rd-line) / 0.7) 1px, transparent 1px, transparent ${60 * PPM}px)`, backgroundPositionY: `${((Math.ceil(open / 60) * 60 - open) * PPM) % (60 * PPM)}px` }}
              >
                {col.blockedLabel ? (
                  <div
                    className="pointer-events-none absolute inset-0 flex items-start justify-center pt-6"
                    style={{ backgroundImage: "repeating-linear-gradient(135deg, rgb(var(--rd-line) / 0.55) 0, rgb(var(--rd-line) / 0.55) 6px, transparent 6px, transparent 14px)" }}
                    aria-hidden
                  >
                    <span className="rounded-full bg-surface px-3 py-1 text-xs font-semibold text-ink-2 shadow-card">{col.blockedLabel}</span>
                  </div>
                ) : null}
                {(col.blockedLabel ? [] : (col.off ?? [])).map(([from, to]) => (
                  <div key={`off-${from}`} className="pointer-events-none absolute inset-x-0 bg-[rgb(var(--rd-line)/0.38)]" style={{ top: (from - open) * PPM, height: (to - from) * PPM }} aria-hidden />
                ))}
                {eventBlocks.map(({ e, start, end }) => (
                  <Link
                    key={`ev-${e.eventId}-${e.startAt}`}
                    href={`/eventos?evento=${e.eventId}`}
                    className="absolute inset-x-1 overflow-hidden rounded-lg border border-accent/50 px-2 py-1 text-left text-xs shadow-sm transition hover:shadow-pop"
                    style={{
                      top: (start - open) * PPM + 1,
                      height: Math.max(22, (end - start) * PPM - 2),
                      backgroundImage:
                        "repeating-linear-gradient(135deg, rgb(var(--rd-accent) / 0.16) 0, rgb(var(--rd-accent) / 0.16) 8px, rgb(var(--rd-accent) / 0.07) 8px, rgb(var(--rd-accent) / 0.07) 16px)",
                    }}
                    title={`Evento: ${e.title} · ${hhmm(start)}–${hhmm(end)}`}
                    aria-label={`Evento ${e.title}, de ${hhmm(start)} a ${hhmm(end)}`}
                  >
                    <span className="flex items-center gap-1 truncate font-semibold text-accent-strong">
                      <CalendarHeart className="h-3 w-3 shrink-0" aria-hidden />
                      <span className="truncate">{e.title}</span>
                    </span>
                    {(end - start) * PPM > 34 ? (
                      <span className="block truncate text-ink-2">
                        Evento · {hhmm(start)}–{hhmm(end)}
                      </span>
                    ) : null}
                  </Link>
                ))}

                {groupBlocks.map(({ g, start, end }) => {
                  const taken = g.capacity - g.seatsLeft;
                  const dragKey = `grp:${g.id}`;
                  const dragging = drag?.id === dragKey;
                  // F-017: se arrastra igual que una cita (de 15 en 15 min y entre columnas) mientras no haya terminado.
                  const draggable = canEdit && Boolean(onMoveGroup) && new Date(g.endAt) > now;
                  return (
                    <button
                      key={`grp-${g.id}`}
                      type="button"
                      onPointerDown={(e) => {
                        if (!draggable || e.button !== 0) return;
                        dragStart.current = { x: e.clientX, y: e.clientY, colIndex: ci };
                        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                      }}
                      onPointerMove={(e) => {
                        const s = dragStart.current;
                        if (!s) return;
                        const dy = e.clientY - s.y;
                        const dx = e.clientX - s.x;
                        if (!drag && Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
                        setDrag({ id: dragKey, dy: Math.round(dy / (SNAP * PPM)) * SNAP * PPM, colIndex: colIndexAt(e.clientX, s.colIndex), moved: true });
                      }}
                      onPointerUp={() => {
                        const s = dragStart.current;
                        dragStart.current = null;
                        if (drag?.moved && drag.id === dragKey && s) {
                          justDragged.current = true;
                          window.setTimeout(() => { justDragged.current = false; }, 0);
                          const deltaMin = Math.round(drag.dy / PPM / SNAP) * SNAP;
                          const target = columns[drag.colIndex] ?? col;
                          setDrag(null);
                          if (deltaMin !== 0 || target.id !== col.id) onMoveGroup?.(g, target, start + deltaMin);
                          return;
                        }
                        setDrag(null);
                      }}
                      onClick={() => {
                        if (!justDragged.current) onOpenGroup?.(g.id);
                      }}
                      className={cn(
                        "absolute inset-x-1 z-[1] overflow-hidden rounded-lg border border-l-4 border-violet-300 border-l-violet-600 bg-violet-50 px-2 py-1 text-left text-xs shadow-sm transition hover:shadow-pop",
                        draggable && "cursor-grab active:cursor-grabbing",
                        dragging && "z-[5] scale-[1.02] shadow-pop",
                      )}
                      style={{
                        top: (start - open) * PPM + 1 + (dragging ? drag.dy : 0),
                        height: Math.max(22, (end - start) * PPM - 2),
                        transform: dragging && drag.colIndex !== ci ? `translateX(${shift(ci, drag.colIndex)}px)` : undefined,
                        touchAction: draggable ? "none" : undefined,
                      }}
                      title={`Sesión grupal: ${g.title} · ${taken}/${g.capacity}`}
                      aria-label={`Sesión grupal ${g.title}, de ${hhmm(start)} a ${hhmm(end)}, ${taken} de ${g.capacity} inscritos`}
                    >
                      <span className="flex items-center gap-1 truncate font-semibold text-violet-900">
                        <UsersRound className="h-3 w-3 shrink-0" aria-hidden />
                        <span className="truncate">{g.title}</span>
                        <span className="ml-auto shrink-0 rounded-full bg-white px-1.5 tabular-nums">{taken}/{g.capacity}</span>
                      </span>
                      {(end - start) * PPM > 34 ? (
                        <span className="block truncate text-violet-900/80">
                          {g.participants.length ? g.participants.map((p) => p.patientName.split(" ")[0]).join(", ") : "Sin inscritos"}
                        </span>
                      ) : null}
                    </button>
                  );
                })}

                {gaps.map((g) => (
                  <button
                    key={`gap-${g.start}`}
                    type="button"
                    onClick={() => onCreate(col, g.start)}
                    className="group absolute inset-x-1.5 flex items-start justify-center rounded-lg border border-dashed border-transparent pt-1 text-xs text-ink-3 opacity-0 transition hover:border-accent-strong/50 hover:bg-accent-soft/40 hover:text-accent-strong hover:opacity-100 focus-visible:opacity-100"
                    style={{ top: (g.start - open) * PPM + 2, height: (g.end - g.start) * PPM - 4 }}
                    aria-label={`Agendar en ${col.title} a las ${hhmm(g.start)}`}
                  >
                    <span className="inline-flex items-center gap-1"><Plus className="h-3.5 w-3.5" aria-hidden />Libre {hhmm(g.start)}–{hhmm(g.end)}</span>
                  </button>
                ))}

                {placed.map(({ a, start, end, col: c, cols }) => {
                  const st = visibleState(a, now);
                  const dragging = drag?.id === a.id;
                  const top = (start - open) * PPM + (dragging ? drag.dy : 0);
                  const h = Math.max(22, (end - start) * PPM - 2);
                  const draggable = canEdit && (a.status === "SCHEDULED" || a.status === "CONFIRMED");
                  // Varias citas a la misma hora en una columna angosta (semana): bloque compacto.
                  const narrow = widthOf(ci) / cols < 96;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onPointerDown={(e) => {
                        if (!draggable || e.button !== 0) return;
                        dragStart.current = { x: e.clientX, y: e.clientY, colIndex: ci };
                        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                      }}
                      onPointerMove={(e) => {
                        const s = dragStart.current;
                        if (!s) return;
                        const dy = e.clientY - s.y;
                        const dx = e.clientX - s.x;
                        if (!drag && Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
                        setDrag({ id: a.id, dy: Math.round(dy / (SNAP * PPM)) * SNAP * PPM, colIndex: colIndexAt(e.clientX, s.colIndex), moved: true });
                      }}
                      onPointerUp={() => {
                        const s = dragStart.current;
                        dragStart.current = null;
                        if (drag?.moved && s) {
                          justDragged.current = true;
                          window.setTimeout(() => { justDragged.current = false; }, 0);
                          const deltaMin = Math.round(drag.dy / PPM / SNAP) * SNAP;
                          const target = columns[drag.colIndex] ?? col;
                          setDrag(null);
                          if (deltaMin !== 0 || target.id !== col.id) onMove(a, target, start + deltaMin);
                          return;
                        }
                        setDrag(null);
                      }}
                      onClick={() => {
                        if (!justDragged.current) onOpen(a);
                      }}
                      className={cn(
                        "absolute overflow-hidden rounded-lg border border-line border-l-4 py-1 text-left text-xs shadow-sm transition-[box-shadow,transform] duration-fast hover:z-[1] hover:shadow-pop focus-visible:z-[1]",
                        TONE_BLOCK[st.key],
                        draggable && "cursor-grab active:cursor-grabbing",
                        dragging && "z-[5] scale-[1.02] shadow-pop",
                        narrow ? "px-1" : "px-2",
                      )}
                      title={`${a.isOverbook ? "Sobrecupo · " : ""}${a.videoLink ? "Videollamada · " : ""}${hhmm(start)} ${patientName(a)} · ${st.label} · ${a.box.name}`}
                      style={{
                        top,
                        height: h,
                        left: `calc(${(c / cols) * 100}% + 4px)`,
                        width: `calc(${100 / cols}% - 8px)`,
                        transform: dragging && drag.colIndex !== ci ? `translateX(${shift(ci, drag.colIndex)}px)` : undefined,
                        touchAction: draggable ? "none" : undefined,
                      }}
                      aria-label={`${a.isOverbook ? "Sobrecupo, " : ""}${a.videoLink ? "Videollamada, " : ""}${hhmm(start)} ${patientName(a)}, ${st.label}`}
                    >
                      {a.isOverbook ? (
                        <span aria-hidden className="pointer-events-none absolute right-1 top-1 rounded bg-warning px-1 text-[9px] font-bold leading-[13px] text-white">SC</span>
                      ) : null}
                      {narrow ? (
                        <>
                          <span className="block truncate text-[11px] font-semibold tabular-nums text-ink">{hhmm(start)}</span>
                          {h > 34 ? <span className="block truncate text-[11px] text-ink-2">{a.patient.firstName}</span> : null}
                        </>
                      ) : (
                        <>
                          <span className="block truncate font-semibold text-ink">
                            {a.videoLink ? <Video className="mr-1 inline h-3.5 w-3.5 align-[-2px] text-accent-strong" aria-hidden /> : null}
                            <span className="tabular-nums">{hhmm(start)}</span> {patientName(a)}
                          </span>
                          {a.treatment && h > 50 ? <span className="block truncate text-ink-2">{a.treatment.name}</span> : null}
                          {h > 34 ? <span className="block truncate text-ink-2">{st.label}{columns.length === 7 || columns[0]?.id.startsWith("box:") ? "" : ` · ${a.box.name}`}</span> : null}
                        </>
                      )}
                    </button>
                  );
                })}

                {isToday && nowMin >= open && nowMin <= close ? (
                  <div className="pointer-events-none absolute inset-x-0 z-[4] flex items-center" style={{ top: (nowMin - open) * PPM }} aria-hidden>
                    <span className="-ml-1 h-2.5 w-2.5 rounded-full bg-danger" />
                    <span className="h-0.5 flex-1 bg-danger" />
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
