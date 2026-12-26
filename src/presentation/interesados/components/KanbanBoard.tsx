"use client";

/**
 * Tablero del CRM con la coreografía de arrastre de la referencia Solvik (GSAP):
 * - Al tomar una tarjeta se levanta (escala 1,04 con rebote) y proyecta sombra; queda un hueco punteado.
 * - Sigue al puntero con un leve retraso y se inclina según la velocidad (hasta ±10°).
 * - Las tarjetas de la columna destino se corren para hacerle espacio; la columna se tiñe de su color.
 * - Cerca de los bordes el tablero y la columna se desplazan solos.
 * - Al soltar en una columna se asienta en su hueco con un pequeño rebote; en una columna plegada,
 *   la columna la "absorbe" y su contador late.
 * - "Ganado" y "Perdido" son zonas de cierre: la tarjeta se encoge girando hacia la zona, la zona rebota
 *   (elástico), y en Ganado sube "+$" y el total cuenta. Un aviso permite deshacer.
 * Más flexible que antes: las columnas se reparten el ancho disponible, se pliegan a un riel (y se
 * recuerda) y cada una tiene "+" para agregar ahí (al pasar el cursor por su cabecera).
 * Cada cambio de etapa (arrastre, "Avanzar", el detalle o la lista) hace latir la tarjeta con el color
 * de su nueva etapa. En pantallas táctiles se toma con una pulsación larga (280 ms).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronsLeftRight, Plus, Trophy, X } from "lucide-react";
import type { Lead } from "@/domain/leads/entities/Lead";
import type { PipelineColumn } from "@/domain/leads/entities/Pipeline";
import { bump, countTo, d, flash, floatUp, gsap, reduced, riseIn, tilesIn } from "@/presentation/ui/fx";
import { toast } from "@/presentation/ui/toast";
import type { RecentMove } from "../LeadsViewModel";
import { isLostColumn, isWonColumn, money, moneyShort } from "../leadInsights";
import KanbanCard from "./KanbanCard";

type Props = {
  columns: PipelineColumn[];
  leads: Lead[];
  collapsed: string[];
  now: Date;
  recentMove: RecentMove | null;
  onLeadClick: (id: string) => void;
  onMove: (leadId: string, toColumnId: string) => void;
  onArchive: (id: string) => void;
  onDelete: (id: string) => void;
  onToggleColumn: (columnId: string) => void;
  onAddInColumn: (columnId: string) => void;
  /** Abre la vista de lista (para ver los cerrados). */
  onShowTable?: () => void;
};

const cx = (...p: Array<string | false | null | undefined>) => p.filter(Boolean).join(" ");

type Drag = { id: string; col: string; index: number };
type Target = { kind: "col"; col: string } | { kind: "end"; col: string; won: boolean } | null;

const RAIL = 58;

export default function KanbanBoard({
  columns,
  leads,
  collapsed,
  now,
  recentMove,
  onLeadClick,
  onMove,
  onArchive,
  onDelete,
  onToggleColumn,
  onAddInColumn,
  onShowTable,
}: Props) {
  const wonCol = columns.find(isWonColumn);
  const lostCol = columns.find(isLostColumn);
  const openCols = useMemo(() => columns.filter((c) => c !== wonCol && c !== lostCol), [columns, wonCol, lostCol]);
  const boardRef = useRef<HTMLDivElement>(null);
  const colsRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<Target>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const lastDrop = useRef(0);
  // "Deshacer" llega segundos después: usa siempre la versión actual de onMove (la vieja ve los datos de antes).
  const moveRef = useRef(onMove);
  moveRef.current = onMove;
  const collapsedSet = useMemo(() => new Set(collapsed), [collapsed]);

  // ---------------------------------------------------------------- reparto en columnas
  const byCol = useMemo(() => {
    const m = new Map<string, Lead[]>(columns.map((c) => [c.id, []]));
    for (const l of leads) m.get(l.columnId)?.push(l);
    return m;
  }, [columns, leads]);

  /** Etapa siguiente de cada etapa abierta: la próxima abierta o, desde la última, Ganado. */
  const nextOf = useMemo(() => {
    const m = new Map<string, PipelineColumn | null>();
    openCols.forEach((c, i) => m.set(c.id, openCols[i + 1] ?? wonCol ?? null));
    return m;
  }, [openCols, wonCol]);

  /** "Avanzar" desde la tarjeta: función estable para que las tarjetas no se redibujen todas. */
  const advanceRef = useRef<(id: string) => void>(() => {});
  advanceRef.current = (id: string) => {
    const lead = leads.find((l) => l.id === id);
    const next = lead ? nextOf.get(lead.columnId) : null;
    if (!lead || !next) return;
    const from = lead.columnId;
    onMove(id, next.id);
    if (isWonColumn(next)) {
      const zone = boardRef.current?.querySelector<HTMLElement>(`[data-end="${next.id}"]`);
      if (zone) {
        floatUp(zone, `+${money(lead.estimatedBudget ?? 0)}`);
        bump(zone.querySelector("[data-end-ico]"));
      }
    }
    toast(isWonColumn(next) ? `${lead.name || "Interesado"} ganado · ${money(lead.estimatedBudget ?? 0)}` : `${lead.name || "Interesado"} pasó a ${next.name}`, {
      icon: isWonColumn(next) ? "trophy" : "check",
      undo: () => moveRef.current(id, from),
    });
  };
  const onAdvance = useCallback((id: string) => advanceRef.current(id), []);

  /** Lo que se dibuja: durante el arrastre, el lead arrastrado es un hueco en su posición destino. */
  const view = useMemo(() => {
    const m = new Map<string, Array<{ lead: Lead; hole: boolean }>>();
    for (const c of openCols) {
      if (collapsedSet.has(c.id)) {
        m.set(c.id, []);
        continue;
      }
      const list = (byCol.get(c.id) ?? []).filter((l) => l.id !== drag?.id).map((lead) => ({ lead, hole: false }));
      if (drag && drag.col === c.id) {
        const lead = leads.find((l) => l.id === drag.id);
        if (lead) list.splice(Math.min(drag.index, list.length), 0, { lead, hole: true });
      }
      m.set(c.id, list);
    }
    return m;
  }, [byCol, openCols, drag, leads, collapsedSet]);

  // ---------------------------------------------------------------- FLIP de todas las tarjetas
  const rects = useRef(new Map<string, DOMRect>());
  const measureAll = useCallback(() => {
    const m = new Map<string, DOMRect>();
    boardRef.current?.querySelectorAll<HTMLElement>("[data-card]").forEach((el) => m.set(el.dataset.card!, el.getBoundingClientRect()));
    rects.current = m;
  }, []);
  // "First" de FLIP: dónde está cada tarjeta justo antes de que React cambie el DOM (en el render el
  // DOM todavía es el anterior). Así un scroll, un cambio de tamaño, el resumen que se oculta o una
  // animación de entrada no dejan medidas viejas que harían saltar las tarjetas en el siguiente cambio.
  if (typeof window !== "undefined" && boardRef.current) measureAll();
  useLayoutEffect(() => {
    const before = rects.current;
    if (!reduced() && before.size) {
      const dragging = !!dragRef.current;
      let fresh = 0;
      boardRef.current?.querySelectorAll<HTMLElement>("[data-card]").forEach((el) => {
        const was = before.get(el.dataset.card!);
        if (!was) {
          // Tarjeta que aparece (filtro, columna que se despliega, interesado nuevo): entra con un fundido.
          if (!dragging) gsap.fromTo(el, { opacity: 0, y: 8, scale: 0.97 }, { opacity: 1, y: 0, scale: 1, duration: 0.4, ease: "power3.out", delay: Math.min(fresh++, 10) * 0.025, clearProps: "opacity,transform" });
          return;
        }
        const now = el.getBoundingClientRect();
        const dx = was.left - now.left;
        const dy = was.top - now.top;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
        gsap.killTweensOf(el, "x,y");
        gsap.fromTo(el, { x: dx, y: dy }, dragging ? { x: 0, y: 0, duration: 0.34, ease: "power3.out", clearProps: "transform" } : { x: 0, y: 0, duration: 0.5, ease: "power3.inOut", clearProps: "transform" });
      });
    }
    measureAll();
  });

  // Entrada: columnas con giro alterno y luego sus tarjetas.
  useEffect(() => {
    tilesIn(colsRef.current?.querySelectorAll("[data-col]"), { stagger: 0.06 });
    riseIn(colsRef.current?.querySelectorAll("[data-card]"), { y: 16, stagger: 0.025, delay: 0.25 });
  }, []);

  // Conteos y totales: cuentan y destellan cuando cambian.
  const prevCounts = useRef(new Map<string, number>());
  useEffect(() => {
    for (const c of columns) {
      const n = (byCol.get(c.id) ?? []).length;
      const was = prevCounts.current.get(c.id);
      const root = boardRef.current?.querySelector(`[data-colid="${c.id}"]`);
      if (was !== undefined && was !== n) flash(root?.querySelector("[data-count]") ?? null);
      const total = (byCol.get(c.id) ?? []).reduce((s, l) => s + (l.estimatedBudget ?? 0), 0);
      countTo(root?.querySelector("[data-total]") ?? null, total, moneyShort, { duration: was === undefined ? 1.2 : 0.9 });
      prevCounts.current.set(c.id, n);
    }
  }, [byCol, columns]);

  // Cambio de etapa: la tarjeta late con el color de su nueva etapa (después de asentarse si venía arrastrada)
  // y el contador de la columna lanza una onda.
  useEffect(() => {
    if (!recentMove) return;
    const sinceDrop = performance.now() - lastDrop.current;
    const wait = sinceDrop < 700 ? 460 : 60;
    const t = window.setTimeout(() => {
      const lead = leads.find((l) => l.id === recentMove.id);
      const color = columns.find((c) => c.id === lead?.columnId)?.color ?? "#50c9d5";
      const card = boardRef.current?.querySelector<HTMLElement>(`[data-card="${recentMove.id}"]`);
      if (card) {
        card.style.setProperty("--t", color);
        card.classList.remove("zs-moved");
        void card.offsetWidth;
        card.classList.add("zs-moved");
      }
      const count = boardRef.current?.querySelector<HTMLElement>(`[data-colid="${lead?.columnId}"] [data-count]`);
      if (count) {
        count.style.setProperty("--t", color);
        count.classList.remove("zs-ping");
        void count.offsetWidth;
        count.classList.add("zs-ping");
      }
    }, wait);
    return () => window.clearTimeout(t);
    // Solo cuando llega un movimiento nuevo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recentMove?.seq]);

  // ---------------------------------------------------------------- arrastre
  const press = useRef<{ id: string; x: number; y: number; pid: number; touch: boolean; timer: number; el: HTMLElement } | null>(null);
  const live = useRef<{
    id: string;
    from: string;
    fly: HTMLDivElement;
    offX: number;
    offY: number;
    x: number;
    y: number;
    lastX: number;
    lastT: number;
    vx: number;
    qx: (v: number) => void;
    qy: (v: number) => void;
    qr: (v: number) => void;
    target: Target;
    tick: () => void;
  } | null>(null);

  const colAccent = (colId: string) => columns.find((c) => c.id === colId)?.color ?? "#50c9d5";

  const hitTest = (x: number, y: number): Target => {
    const board = boardRef.current;
    if (!board) return null;
    for (const el of Array.from(board.querySelectorAll<HTMLElement>("[data-end]"))) {
      const r = el.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return { kind: "end", col: el.dataset.end!, won: el.dataset.won === "1" };
    }
    const area = colsRef.current?.getBoundingClientRect();
    if (!area || y < area.top - 40 || y > area.bottom + 40) return null;
    for (const el of Array.from(board.querySelectorAll<HTMLElement>("[data-col]"))) {
      const r = el.getBoundingClientRect();
      if (x >= r.left - 8 && x <= r.right + 8) return { kind: "col", col: el.dataset.col! };
    }
    return null;
  };

  /** Índice del hueco en la columna: antes de la primera tarjeta cuyo centro queda bajo el puntero. */
  const indexIn = (colId: string, y: number, id: string) => {
    const cards = Array.from(boardRef.current?.querySelectorAll<HTMLElement>(`[data-col="${colId}"] [data-card]`) ?? []).filter((el) => el.dataset.card !== id);
    const i = cards.findIndex((el) => {
      const r = el.getBoundingClientRect();
      return y < r.top + r.height / 2;
    });
    return i < 0 ? cards.length : i;
  };

  const retarget = (t: Target) => {
    const s = live.current;
    if (!s) return;
    const same = s.target?.kind === t?.kind && s.target?.col === t?.col;
    s.target = t;
    if (!same) {
      setOver(t);
      const intoRail = t?.kind === "col" && collapsedSet.has(t.col);
      gsap.to(s.fly, { scale: t?.kind === "end" || intoRail ? 0.9 : 1.04, duration: d(0.3), ease: "back.out(2)" });
      // La franja de color de la tarjeta toma el color de la columna destino.
      const stripe = s.fly.querySelector<HTMLElement>("[data-accent]");
      if (stripe) stripe.style.background = t?.kind === "end" ? (t.won ? "#16a34a" : "#94a3b8") : colAccent(t?.col ?? s.from);
    }
    if ((t?.kind === "end" || (t?.kind === "col" && collapsedSet.has(t.col))) && dragRef.current?.col) {
      // Sobre una zona de cierre o una columna plegada el hueco se cierra: la tarjeta no vuelve a una lista.
      measureAll();
      setDrag({ id: s.id, col: "", index: 0 });
    }
    if (t?.kind === "col" && !collapsedSet.has(t.col)) {
      const index = indexIn(t.col, s.y, s.id);
      const cur = dragRef.current;
      if (!cur || cur.col !== t.col || cur.index !== index) {
        measureAll();
        setDrag({ id: s.id, col: t.col, index });
      }
    }
  };

  const begin = (id: string, el: HTMLElement, x: number, y: number, pid: number, touch: boolean) => {
    const r = el.getBoundingClientRect();
    const fly = document.createElement("div");
    fly.className = "zs-fly is-lifted";
    Object.assign(fly.style, { width: `${r.width}px`, height: `${r.height}px` });
    const face = el.cloneNode(true) as HTMLElement;
    face.removeAttribute("data-card");
    face.classList.remove("zs-moved");
    face.style.transform = "";
    fly.append(face);
    document.body.append(fly);
    const offX = x - r.left;
    const offY = y - r.top;
    gsap.set(fly, { x: r.left, y: r.top, transformOrigin: `${offX}px ${offY}px` });
    gsap.to(fly, { scale: 1.04, duration: d(0.28), ease: "back.out(2.2)" });
    if (touch) navigator.vibrate?.(8);
    document.documentElement.classList.add("zs-dragging");
    const from = leads.find((l) => l.id === id)?.columnId ?? "";
    const tick = () => {
      const s = live.current;
      if (!s) return;
      s.vx *= 0.88;
      if (!reduced()) s.qr(Math.max(-10, Math.min(10, s.vx * 7)));
      // Desplazamiento automático cerca de los bordes.
      const scroller = colsRef.current;
      if (scroller && s.target?.kind !== "end" && scroller.scrollWidth > scroller.clientWidth + 2) {
        const b = scroller.getBoundingClientRect();
        const dir = s.x < b.left + 56 ? -1 : s.x > b.right - 56 ? 1 : 0;
        if (dir) scroller.scrollLeft += dir * 12;
      }
      if (s.target?.kind === "col") {
        const body = boardRef.current?.querySelector<HTMLElement>(`[data-col="${s.target.col}"] [data-body]`);
        if (body) {
          const b = body.getBoundingClientRect();
          const dir = s.y < b.top + 48 ? -1 : s.y > b.bottom - 48 ? 1 : 0;
          if (dir && s.y > b.top - 20 && s.y < b.bottom + 20) body.scrollTop += dir * 10;
        }
      }
    };
    live.current = {
      id,
      from,
      fly,
      offX,
      offY,
      x,
      y,
      lastX: x,
      lastT: performance.now(),
      vx: 0,
      qx: gsap.quickTo(fly, "x", { duration: d(0.16) || 0.001, ease: "power3.out" }),
      qy: gsap.quickTo(fly, "y", { duration: d(0.16) || 0.001, ease: "power3.out" }),
      qr: gsap.quickTo(fly, "rotation", { duration: d(0.4) || 0.001, ease: "power3.out" }),
      target: null,
      tick,
    };
    gsap.ticker.add(tick);
    try {
      boardRef.current?.setPointerCapture(pid);
    } catch {}
    measureAll();
    setDrag({ id, col: from, index: (byCol.get(from) ?? []).findIndex((l) => l.id === id) });
    retarget({ kind: "col", col: from });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (live.current || press.current || e.button !== 0 || !e.isPrimary) return;
    const t = e.target as HTMLElement;
    const card = t.closest<HTMLElement>("[data-card]");
    if (!card || t.closest("button, a, input")) return;
    const touch = e.pointerType === "touch";
    press.current = { id: card.dataset.card!, x: e.clientX, y: e.clientY, pid: e.pointerId, touch, timer: 0, el: card };
    if (touch) {
      card.classList.add("is-pressing");
      press.current.timer = window.setTimeout(() => {
        const p = press.current;
        if (!p) return;
        p.el.classList.remove("is-pressing");
        press.current = null;
        begin(p.id, p.el, p.x, p.y, p.pid, true);
      }, 280);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = press.current;
    if (p && !live.current && e.pointerId === p.pid) {
      const dist = Math.hypot(e.clientX - p.x, e.clientY - p.y);
      if (p.touch) {
        if (dist > 8) cancelPress();
        return;
      }
      if (dist <= 5) return;
      press.current = null;
      begin(p.id, p.el, p.x, p.y, p.pid, false);
    }
    const s = live.current;
    if (!s) return;
    const now = performance.now();
    const dt = Math.max(1, now - s.lastT);
    s.vx = s.vx * 0.6 + ((e.clientX - s.lastX) / dt) * 0.4;
    s.lastX = e.clientX;
    s.lastT = now;
    s.x = e.clientX;
    s.y = e.clientY;
    s.qx(s.x - s.offX);
    s.qy(s.y - s.offY);
    retarget(hitTest(s.x, s.y));
  };

  const cancelPress = () => {
    const p = press.current;
    if (!p) return;
    clearTimeout(p.timer);
    p.el.classList.remove("is-pressing");
    press.current = null;
  };

  /** La tarjeta en vuelo se encoge girando hasta el centro de un elemento (zona de cierre o columna plegada). */
  const absorbInto = (s: NonNullable<typeof live.current>, target: HTMLElement, spin: number, onHit: () => void) => {
    const z = target.getBoundingClientRect();
    const w = s.fly.offsetWidth;
    const h = s.fly.offsetHeight;
    const k = 0.22;
    gsap
      .timeline({ onComplete: () => s.fly.remove() })
      .to(s.fly, {
        x: z.left + z.width / 2 - s.offX - (w / 2 - s.offX) * k,
        y: z.top + Math.min(z.height / 2, 90) - s.offY - (h / 2 - s.offY) * k,
        scale: k,
        rotation: spin,
        duration: d(0.55),
        ease: "power3.in",
      })
      .to(s.fly, { opacity: 0, duration: d(0.2) }, "-=0.18")
      .add(onHit, "-=0.12");
  };

  const finish = (cancel: boolean) => {
    const s = live.current;
    if (!s) return;
    live.current = null;
    lastDrop.current = performance.now();
    gsap.ticker.remove(s.tick);
    document.documentElement.classList.remove("zs-dragging");
    setOver(null);
    const lead = leads.find((l) => l.id === s.id);
    const t = cancel ? null : s.target;

    // Zona de cierre: la tarjeta se encoge girando hacia el centro de la zona.
    if (t?.kind === "end" && lead) {
      const zone = boardRef.current?.querySelector<HTMLElement>(`[data-end="${t.col}"]`);
      if (zone) {
        absorbInto(s, zone, t.won ? 8 : -8, () => {
          zone.classList.add("is-hit");
          if (!reduced()) gsap.fromTo(zone, { scale: 1.06 }, { scale: 1, duration: 0.6, ease: "elastic.out(1, 0.45)", clearProps: "transform" });
          gsap.delayedCall(0.6, () => zone.classList.remove("is-hit"));
          if (t.won) {
            floatUp(zone, `+${money(lead.estimatedBudget ?? 0)}`);
            bump(zone.querySelector("[data-end-ico]"));
          }
        });
      } else s.fly.remove();
      setDrag(null);
      const from = s.from;
      onMove(lead.id, t.col);
      toast(t.won ? `${lead.name || "Interesado"} ganado · ${money(lead.estimatedBudget ?? 0)}` : `${lead.name || "Interesado"} marcado como perdido`, {
        icon: t.won ? "trophy" : "check",
        undo: () => moveRef.current(lead.id, from),
      });
      return;
    }

    // Columna plegada: la columna absorbe la tarjeta y su contador late.
    if (t?.kind === "col" && collapsedSet.has(t.col) && lead) {
      const rail = boardRef.current?.querySelector<HTMLElement>(`[data-col="${t.col}"]`);
      if (rail && t.col !== s.from) {
        absorbInto(s, rail, 0, () => {
          if (!reduced()) gsap.fromTo(rail, { scale: 1.05 }, { scale: 1, duration: 0.6, ease: "elastic.out(1, 0.45)", clearProps: "transform" });
        });
        setDrag(null);
        const from = s.from;
        onMove(lead.id, t.col);
        toast(`Movido a ${columns.find((c) => c.id === t.col)?.name ?? "otra etapa"}`, { undo: () => moveRef.current(lead.id, from) });
        return;
      }
    }

    // Columna (o cancelar): se asienta sobre su hueco con un pequeño rebote.
    const dest = t?.kind === "col" && !collapsedSet.has(t.col) ? t.col : s.from;
    if (dest === s.from) {
      measureAll();
      setDrag({ id: s.id, col: s.from, index: (byCol.get(s.from) ?? []).findIndex((l) => l.id === s.id) });
    }
    requestAnimationFrame(() => {
      const hole = boardRef.current?.querySelector<HTMLElement>(`[data-card="${s.id}"]`)?.getBoundingClientRect();
      gsap.killTweensOf(s.fly, "x,y,rotation,scale");
      s.fly.classList.add("is-settling");
      if (!hole) {
        // Su columna está plegada o filtrada: la tarjeta se desvanece en su lugar.
        gsap.to(s.fly, { opacity: 0, scale: 0.9, rotation: 0, duration: d(0.3), onComplete: () => { s.fly.remove(); measureAll(); setDrag(null); } });
        return;
      }
      gsap.to(s.fly, {
        x: hole.left,
        y: hole.top,
        rotation: 0,
        scale: 1,
        duration: d(0.42),
        ease: "back.out(1.25)",
        onComplete: () => {
          s.fly.remove();
          measureAll();
          setDrag(null);
        },
      });
    });
    if (lead && dest !== s.from) {
      const from = s.from;
      onMove(lead.id, dest);
      toast(`Movido a ${columns.find((c) => c.id === dest)?.name ?? "otra etapa"}`, { undo: () => moveRef.current(lead.id, from) });
    }
  };

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && finish(true);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  });

  const endZone = (col: PipelineColumn | undefined, won: boolean) => {
    if (!col) return null;
    const list = byCol.get(col.id) ?? [];
    const hot = over?.kind === "end" && over.col === col.id;
    return (
      <button
        type="button"
        data-end={col.id}
        data-won={won ? "1" : "0"}
        data-colid={col.id}
        onClick={onShowTable}
        className={cx(
          "zs-end group relative flex h-[136px] flex-none flex-col max-sm:h-16 max-sm:flex-1 max-sm:flex-row max-sm:py-2 items-center justify-center gap-2 rounded-[18px] border border-dashed px-2 py-4 text-center transition-colors",
          hot && "is-over"
        )}
        style={{ "--t": won ? "#16a34a" : "#94a3b8" } as CSSProperties}
        title="Suelta aquí para cerrar · clic para ver en la lista"
      >
        <span
          data-end-ico
          className={cx(
            "grid h-9 w-9 place-items-center rounded-full transition-transform duration-500 [transition-timing-function:cubic-bezier(.34,1.56,.64,1)] group-hover:scale-110",
            won ? "bg-[#16a34a]/10 text-[#15803d]" : "bg-slate-100 text-slate-500"
          )}
        >
          {won ? <Trophy className="h-4 w-4" strokeWidth={2} /> : <X className="h-4 w-4" strokeWidth={2} />}
        </span>
        <span className="grid gap-0.5">
          <b className="text-sm font-semibold text-slate-800">{col.name}</b>
          <small className="text-xs tabular-nums text-slate-500">
            <span data-count className="inline-block rounded-full">{list.length}</span>
            {won ? (
              <>
                {" · "}
                <span data-total />
              </>
            ) : null}
          </small>
        </span>
      </button>
    );
  };

  return (
    <div
      ref={boardRef}
      className="flex h-full gap-3 pb-1 max-sm:flex-col"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (live.current ? finish(false) : cancelPress())}
      onPointerCancel={() => (live.current ? finish(true) : cancelPress())}
      onClickCapture={(e) => {
        // El clic que termina un arrastre no abre la tarjeta.
        if (performance.now() - lastDrop.current < 250) e.stopPropagation();
      }}
    >
      <div ref={colsRef} className="flex min-h-0 min-w-0 flex-1 gap-3 overflow-x-auto pb-2 pr-1">
        {openCols.map((col) => {
          const items = view.get(col.id) ?? [];
          const all = byCol.get(col.id) ?? [];
          const hot = over?.kind === "col" && over.col === col.id;
          const isCollapsed = collapsedSet.has(col.id);
          const next = nextOf.get(col.id) ?? null;
          return (
            <section
              key={col.id}
              data-col={col.id}
              data-colid={col.id}
              aria-label={`${col.name}: ${all.length} interesados`}
              className={cx("zs-col relative flex shrink-0 flex-col rounded-[18px] bg-slate-100/70", hot && "is-over")}
              style={
                {
                  "--t": col.color,
                  flexGrow: isCollapsed ? 0 : 1,
                  flexBasis: isCollapsed ? RAIL : 0,
                  minWidth: isCollapsed ? RAIL : 228,
                  maxWidth: isCollapsed ? RAIL : 400,
                } as CSSProperties
              }
            >
              {isCollapsed ? (
                // Riel plegado: color, cantidad y nombre en vertical. Sigue recibiendo tarjetas.
                <button
                  type="button"
                  onClick={() => onToggleColumn(col.id)}
                  className="group flex h-full w-full flex-col items-center gap-3 rounded-[18px] px-1 py-4 outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                  title={`Desplegar ${col.name}`}
                  aria-label={`Desplegar ${col.name}`}
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: col.color }} />
                  <span data-count className="inline-block rounded-full text-xs font-semibold tabular-nums text-slate-500">
                    {all.length}
                  </span>
                  <span className="text-sm font-semibold text-slate-600 [writing-mode:vertical-rl] group-hover:text-slate-900">{col.name}</span>
                  <ChevronsLeftRight className="mt-auto h-4 w-4 text-slate-400 transition-transform duration-300 group-hover:scale-125 group-hover:text-slate-700" strokeWidth={2} />
                  <b data-total className="sr-only" />
                </button>
              ) : (
                <>
                  <div className="group relative flex items-center gap-2 px-3.5 pb-1 pt-3">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: col.color }} />
                    <span className="min-w-0 truncate text-sm font-semibold text-slate-800">{col.name}</span>
                    <span data-count className="inline-block shrink-0 rounded-full text-xs font-medium tabular-nums text-slate-400">
                      {all.length}
                    </span>
                    <b data-total className="ml-auto whitespace-nowrap text-xs font-medium tabular-nums text-slate-400 transition-opacity group-focus-within:opacity-0 group-hover:opacity-0 [@media(hover:none)]:opacity-0" />
                    {/* Al pasar el cursor por la cabecera: agregar aquí y plegar. */}
                    <span className="absolute right-2 top-1.5 flex scale-90 items-center gap-0.5 opacity-0 transition-[opacity,transform] duration-300 [transition-timing-function:cubic-bezier(.34,1.56,.64,1)] group-focus-within:scale-100 group-focus-within:opacity-100 group-hover:scale-100 group-hover:opacity-100 [@media(hover:none)]:scale-100 [@media(hover:none)]:opacity-100">
                      <button
                        type="button"
                        onClick={() => onAddInColumn(col.id)}
                        className="grid h-7 w-7 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-white hover:text-slate-900"
                        aria-label={`Agregar interesado en ${col.name}`}
                        title={`Agregar en ${col.name}`}
                      >
                        <Plus className="h-3.5 w-3.5" strokeWidth={2.4} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleColumn(col.id)}
                        className="grid h-7 w-7 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-white hover:text-slate-900"
                        aria-label={`Plegar ${col.name}`}
                        title="Plegar columna"
                      >
                        <ChevronsLeftRight className="h-3.5 w-3.5" strokeWidth={2.2} />
                      </button>
                    </span>
                  </div>
                  <div data-body className="flex flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2.5 pt-1.5">
                    {items.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => onAddInColumn(col.id)}
                        className="flex h-20 items-center justify-center gap-1.5 rounded-[14px] border border-dashed border-slate-300/70 text-xs text-slate-400 transition-colors hover:border-slate-400 hover:text-slate-600"
                      >
                        <Plus className="h-3.5 w-3.5" strokeWidth={2.2} /> Agregar
                      </button>
                    ) : null}
                    {items.map(({ lead, hole }) => (
                      <div key={lead.id} data-card={lead.id} className={cx("zs-card relative rounded-[14px]", hole && "is-hole")}>
                        <KanbanCard
                          lead={lead}
                          columnColor={col.color}
                          now={now}
                          nextStageName={next?.name ?? null}
                          onOpen={onLeadClick}
                          onAdvance={onAdvance}
                          onArchive={onArchive}
                          onDelete={onDelete}
                        />
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>
          );
        })}
      </div>
      {wonCol || lostCol ? (
        <div className="flex w-[112px] shrink-0 flex-col gap-3 pb-2 max-sm:w-full max-sm:flex-row">
          {endZone(wonCol, true)}
          {endZone(lostCol, false)}
        </div>
      ) : null}
    </div>
  );
}
