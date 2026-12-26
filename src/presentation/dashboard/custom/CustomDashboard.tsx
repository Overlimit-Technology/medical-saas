"use client";

/**
 * Vista general del admin: un panel de widgets con la mecanica y el movimiento de Parrilla
 * (Moxen · moxen.cl/recursos), en una rejilla de 12 columnas con casillas de 52 px y huecos de 10 px.
 *
 * · Fuera se ve solo el panel. «Editar» abre el modo edición: ahí aparecen los seis puntos, el tirador, la × y el
 *   engranaje. Nada se guarda hasta «Listo»; «Cancelar» deja todo como estaba.
 * · Un widget se arrastra por su cabecera: sigue al puntero (se levanta y se inclina un pelo), aparece la
 *   rejilla y una sombra de encaje marca donde va a caer. Los vecinos se apartan con un resorte y, al soltar,
 *   todo flota hacia arriba para no dejar huecos. Si se suelta fuera de la rejilla, rebota a su sitio.
 * · El tirador de la esquina cambia el tamaño en pasos de rejilla; el contenido se recompone con el tamaño.
 * · Desde la galeria se arrastra un widget nuevo: nace en su hueco con un resorte o, si se suelta fuera,
 *   vuelve rebotando a la galeria. Con un toque se añade al final.
 * · «Volver al original» lleva los widgets del diseño por defecto a su sitio con un vuelo; los que sobran se apagan.
 * · Teclado: con el foco en el asa, las flechas mueven el widget una casilla; con el foco en el tirador, lo
 *   agrandan o lo achican; Supr lo quita.
 * · Con menos de 880 px de ancho util no hay rejilla: los widgets fluyen a media fila o fila completa, en orden.
 *
 * Las posiciones se escriben directo en el DOM (transform, width y height, con un cache para no repetirlas)
 * y las anima parrilla.css con un resorte: React solo dibuja el contenido, asi que arrastrar no vuelve a
 * dibujar los graficos. El diseño se guarda por usuario y sede.
 */
import "./parrilla.css";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, ChevronRight, Pencil, Plus, RotateCcw } from "lucide-react";
import { chileDateString } from "@/lib/chileTime";
import {
  CRM_EXTRA_RULE,
  CRM_GROUP_PERMISSION,
  DEFAULT_LAYOUTS,
  GRID,
  METRIC_BY_ID,
  clampSpan,
  isTool,
  minSpan,
  newWidget,
  normalizeWidget,
  filterKey,
  placeLayout,
  type DashboardLayout,
  type DashboardScope,
  type MetricDef,
  type MetricResult,
  type WidgetConfig,
  type WidgetFilters,
} from "@/lib/dashboard/catalog";
import type { UserPermission } from "@/lib/permissions";
import { useCan } from "@/presentation/common/useAccess";
import { OFFSET_MAX, OFFSET_MIN, PERIODS, PERIOD_LABEL, resolvePeriod, type PeriodKey } from "@/lib/dashboard/period";
import { compacta, filasUsadas, narrowLayout, previa, type GridItem } from "@/lib/dashboard/pack";
import { EmptyState, Loading, Notice, PageHead, Segmented, View, btnClass } from "@/presentation/ui/zs";
import { WidgetEditor } from "./Panels";
import WidgetCard, { StaticFace, type WidgetData } from "./WidgetCard";
import WidgetGallery, { type NewWidgetDrop } from "./WidgetGallery";
import { sampleResult } from "./samples";
import { useConfirm } from "@/presentation/common/dialogs";

type SaveState = "idle" | "saving" | "saved" | "error";
type MetricMap = Record<string, MetricResult | { error: string }>;
type Punto = { x: number; y: number };
type Mover = { tipo: "mover"; id: string; el: HTMLElement; base: GridItem[]; it: GridItem; dx: number; dy: number; ult: Punto | null; fuera: boolean; pid: number; px: number; py: number };
type Tam = { tipo: "tam"; id: string; el: HTMLElement; base: GridItem[]; it: GridItem; min: { w: number; h: number }; offW: number; offH: number; ult: { w: number; h: number } | null; pid: number; px: number; py: number };
type Nuevo = { tipo: "nuevo"; drop: NewWidgetDrop; base: GridItem[]; it: GridItem; dx: number; dy: number; ult: Punto | null; dentro: boolean; lay: GridItem[] | null; tile: DOMRect; pid: number; px: number; py: number };
type Arrastre = Mover | Tam | Nuevo;
type Pendiente = { drop: NewWidgetDrop; x0: number; y0: number; pid: number; tile: DOMRect };
type Fantasma = { widget: WidgetConfig; w: number; h: number; x: number; y: number };

const NUEVO = "__nuevo__";
/** Cada cuánto se actualizan los datos solos, y cuánto hay que haber estado fuera para actualizar al volver. */
const REFRESH_MS = 5 * 60_000;
const RETURN_MS = 60_000;
const igual = (a: DashboardLayout, b: DashboardLayout) => JSON.stringify([a.period, a.widgets]) === JSON.stringify([b.period, b.widgets]);
const DIRS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const cacheKey = (period: PeriodKey, offset: number) => `${period}:${offset}`;
const lim = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const reduceMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const clona = (items: GridItem[]) => items.map((i) => ({ ...i }));
const itemOf = (w: WidgetConfig): GridItem => ({ id: w.id, x: w.x ?? 0, y: w.y ?? 0, w: w.w, h: w.h });
const filas = (items: GridItem[]) => Math.max(GRID.minRows, filasUsadas(items));
const nombreDe = (w: WidgetConfig | undefined) => (w ? w.title || METRIC_BY_ID.get(w.metric)?.label || "Widget" : "Widget");

/** Un resorte convertido en curva CSS linear(), para lo que se mueve con CSS o con WAAPI (de Parrilla). */
function muelle(k: number, c: number): string {
  if (typeof CSS === "undefined" || !CSS.supports?.("animation-timing-function", "linear(0, 1)")) return "cubic-bezier(.34, 1.56, .64, 1)";
  const pts = [0];
  let x = 0;
  let v = 0;
  let t = 0;
  while (t < 3) {
    v += (k * (1 - x) - c * v) / 240;
    x += v / 240;
    t += 1 / 240;
    pts.push(x);
    if (t > 0.15 && Math.abs(1 - x) < 0.001 && Math.abs(v) < 0.01) break;
  }
  const out: string[] = [];
  for (let i = 0; i <= 40; i++) out.push(pts[Math.round((i / 40) * (pts.length - 1))].toFixed(4));
  out[40] = "1";
  return `linear(${out.join(", ")})`;
}

/** El contenedor que hace scroll (en la app es el <main>), para desplazarlo al arrastrar cerca de los bordes. */
function scrollParent(el: HTMLElement | null): HTMLElement {
  let n = el?.parentElement ?? null;
  while (n) {
    const s = getComputedStyle(n);
    if (/(auto|scroll)/.test(s.overflowY) && n.scrollHeight > n.clientHeight) return n;
    n = n.parentElement;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

export default function CustomDashboard({ scope = "clinica" }: { scope?: DashboardScope } = {}) {
  const can = useCan();
  /** En el CRM se ofrecen sus grupos de métricas, y de cada uno solo si la persona tiene el módulo. */
  const allowed = useCallback(
    (def: MetricDef) => {
      if (scope === "clinica") return true;
      if (!(def.group in CRM_GROUP_PERMISSION) || !CRM_EXTRA_RULE(def)) return false;
      const needed = CRM_GROUP_PERMISSION[def.group];
      return needed == null || can(needed as UserPermission, "view");
    },
    [scope, can]
  );
  // El motor de la rejilla la lee por referencia: si dependiera de ella, se reiniciaría en cada cambio
  // (y cortaría los arrastres y la salida de los widgets quitados).
  const allowedRef = useRef(allowed);
  allowedRef.current = allowed;
  const defaults = DEFAULT_LAYOUTS[scope];
  const api = `/api/dashboard/layout?scope=${scope}`;
  const confirm = useConfirm();
  const router = useRouter();
  const [layout, setLayout] = useState<DashboardLayout | null>(null);
  const [clinicName, setClinicName] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [offset, setOffset] = useState(0);
  const [gallery, setGallery] = useState(false);
  const [galleryDragging, setGalleryDragging] = useState(false);
  const [configId, setConfigId] = useState<string | null>(null);
  const [cache, setCache] = useState<Record<string, MetricMap>>({});
  const [fetchError, setFetchError] = useState<string | null>(null);
  const inFlight = useRef(new Set<string>());
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const layoutRef = useRef<DashboardLayout | null>(null);
  layoutRef.current = layout;
  // Modo edición: `original` es el panel tal como estaba al entrar.
  const [editing, setEditing] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const editingRef = useRef(false);
  const original = useRef<DashboardLayout | null>(null);
  /** Durante la edición cambió algo que no espera a «Listo» (un archivo subido): al cancelar hay que guardarlo. */
  const contentChanged = useRef(false);

  // Lo que React necesita saber del arrastre: las clases de cada tarjeta.
  const [modo, setModo] = useState({ wide: true, half: true });
  const [arrastre, setArrastre] = useState<{ tipo: Arrastre["tipo"]; id: string } | null>(null);
  const [tamSpan, setTamSpan] = useState<{ id: string; w: number; h: number } | null>(null);
  const [rebota, setRebota] = useState<string | null>(null);
  const [nacen, setNacen] = useState<ReadonlySet<string>>(() => new Set());
  const [salientes, setSalientes] = useState<WidgetConfig[]>([]);
  const [fantasma, setFantasma] = useState<Fantasma | null>(null);

  // El motor: elementos, medidas y el arrastre en curso. Nada de esto vuelve a dibujar.
  const raizRef = useRef<HTMLDivElement>(null);
  const cajaRef = useRef<HTMLDivElement>(null);
  const contRef = useRef<HTMLDivElement>(null);
  const rejillaRef = useRef<SVGSVGElement>(null);
  const encajeRef = useRef<HTMLElement>(null);
  const vacioRef = useRef<HTMLButtonElement>(null);
  const vivoRef = useRef<HTMLParagraphElement>(null);
  const fantasmaRef = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<string, HTMLElement>());
  const escrito = useRef(new WeakMap<Element, Record<string, string>>());
  const geo = useRef({ W: 0, colW: 60, fila: GRID.rowPx as number, hueco: GRID.gapPx as number, wide: true, half: true });
  const baseRef = useRef<GridItem[]>([]);
  const vivas = useRef<GridItem[] | null>(null);
  const arr = useRef<Arrastre | null>(null);
  const pend = useRef<Pendiente | null>(null);
  const relojes = useRef(new Set<ReturnType<typeof setTimeout>>());
  const muelles = useRef({ mov: "", bote: "" });
  const scrollEl = useRef<HTMLElement | null>(null);
  const rafScroll = useRef(0);

  // -------------------------------------------------------------------------
  // Diseño: carga y guardado automatico
  // -------------------------------------------------------------------------

  useEffect(() => {
    fetch(api, { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (!json.ok) throw new Error(json.error);
        setLayout(placeLayout(json.data.layout));
        setClinicName(json.data.clinicName);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : "No pudimos cargar tu panel.");
        setLayout(placeLayout(defaults));
      });
  }, [api, defaults]);

  const persist = useCallback((next: DashboardLayout) => {
    clearTimeout(saveTimer.current);
    setSaveState("saving");
    saveTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(api, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(next),
        });
        const json = await res.json();
        if (!json.ok) throw new Error(json.error);
        setSaveState("saved");
      } catch {
        setSaveState("error");
      }
    }, 700);
  }, [api]);

  useEffect(() => () => clearTimeout(saveTimer.current), []);

  /** Cambia el diseño. Fuera del modo edición (el periodo, un archivo) se guarda solo; al editar, espera a «Listo». */
  const change = useCallback(
    (fn: (prev: DashboardLayout) => DashboardLayout) => {
      setLayout((prev) => {
        if (!prev) return prev;
        const next = fn(prev);
        if (next !== prev && !editingRef.current) persist(next);
        return next;
      });
    },
    [persist]
  );

  const parche = useCallback(
    (id: string, patch: Partial<WidgetConfig>) => {
      const apply = (l: DashboardLayout) => ({ ...l, widgets: l.widgets.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
      // Un archivo que terminó de subir mientras se edita no se pierde al cancelar.
      if (editingRef.current && original.current?.widgets.some((x) => x.id === id)) {
        original.current = apply(original.current);
        contentChanged.current = true;
      }
      change(apply);
    },
    [change]
  );

  // -------------------------------------------------------------------------
  // El motor de la rejilla (Parrilla)
  // -------------------------------------------------------------------------

  const motor = useMemo(() => {
    const g = () => geo.current;
    const px = {
      x: (i: number) => i * (g().colW + g().hueco),
      y: (i: number) => i * (g().fila + g().hueco),
      w: (i: number) => i * g().colW + (i - 1) * g().hueco,
      h: (i: number) => i * g().fila + (i - 1) * g().hueco,
    };
    /** Escribe un estilo solo si cambio: asi un arrastre no reescribe los widgets quietos. */
    const poner = (el: HTMLElement, k: "transform" | "width" | "height", v: string) => {
      let c = escrito.current.get(el);
      if (!c) {
        c = {};
        escrito.current.set(el, c);
      }
      if (c[k] !== v) {
        c[k] = v;
        el.style[k] = v;
      }
    };
    const lugar = (el: HTMLElement, it: GridItem, soloPosicion = false) => {
      poner(el, "transform", `translate(${px.x(it.x).toFixed(1)}px,${px.y(it.y).toFixed(1)}px)`);
      if (soloPosicion) return;
      poner(el, "width", `${px.w(it.w).toFixed(1)}px`);
      poner(el, "height", `${px.h(it.h).toFixed(1)}px`);
    };
    /** Lo que se ve: la disposicion viva mientras se arrastra, o la guardada. */
    const actuales = () => vivas.current ?? baseRef.current;
    /** Las casillas de la rejilla entera, aunque la pantalla sea angosta. */
    const anchas = () => (layoutRef.current?.widgets ?? []).map(itemOf);
    const luego = (fn: () => void, ms: number) => {
      const id = setTimeout(() => {
        relojes.current.delete(id);
        fn();
      }, ms);
      relojes.current.add(id);
    };
    const avisa = (s: string) => {
      const v = vivoRef.current;
      if (!v) return;
      v.textContent = "";
      v.textContent = s;
    };

    const pintaRejilla = (items: GridItem[]) => {
      const svg = rejillaRef.current;
      if (!svg || !g().wide) return;
      const n = filas(items);
      const clave = `${n}:${g().colW.toFixed(1)}`;
      if (svg.dataset.k === clave) return;
      svg.dataset.k = clave;
      svg.textContent = "";
      for (let r = 0; r < n; r++)
        for (let c = 0; c < GRID.cols; c++) {
          const e = document.createElementNS("http://www.w3.org/2000/svg", "rect");
          e.setAttribute("x", px.x(c).toFixed(1));
          e.setAttribute("y", px.y(r).toFixed(1));
          e.setAttribute("width", g().colW.toFixed(1));
          e.setAttribute("height", String(g().fila));
          e.setAttribute("rx", "10");
          svg.appendChild(e);
        }
    };

    /** Pone cada widget en su sitio (salvo el que se lleva, que va con el puntero), la altura de la caja y la zona libre. */
    const aplica = (items: GridItem[], omite: string | null = null) => {
      const a = arr.current;
      for (const it of items) {
        const el = els.current.get(it.id);
        if (!el || it.id === omite) continue;
        lugar(el, it, a?.tipo === "tam" && a.id === it.id);
      }
      const caja = cajaRef.current;
      if (caja) poner(caja, "height", `${Math.max(0, px.y(filas(items)) - g().hueco).toFixed(1)}px`);
      pintaRejilla(items);
      const vacio = vacioRef.current;
      if (vacio) {
        const usadas = filasUsadas(items);
        const libres = filas(items) - usadas;
        vacio.classList.toggle("is-visible", libres >= 1 && !a);
        vacio.style.transform = `translateY(${px.y(usadas).toFixed(1)}px)`;
        vacio.style.height = `${Math.max(0, px.h(Math.max(1, libres))).toFixed(1)}px`;
      }
    };

    const ponEncaje = (it: GridItem) => {
      const e = encajeRef.current;
      if (!e) return;
      e.style.transform = `translate(${px.x(it.x).toFixed(1)}px,${px.y(it.y).toFixed(1)}px)`;
      e.style.width = `${px.w(it.w).toFixed(1)}px`;
      e.style.height = `${px.h(it.h).toFixed(1)}px`;
    };

    /** ¿Esta el puntero dentro de la rejilla (con un margen)? */
    const dentroDe = (x: number, y: number) => {
      const caja = cajaRef.current;
      if (!caja) return false;
      const r = caja.getBoundingClientRect();
      return x >= r.left - 36 && x <= r.right + 36 && y >= r.top - 40 && y <= r.bottom + 70;
    };
    const celda = (a: { dx: number; dy: number; px: number; py: number }, w: number) => {
      const r = cajaRef.current!.getBoundingClientRect();
      const x = a.px - r.left - a.dx;
      const y = a.py - r.top - a.dy;
      return { px: x, py: y, gx: lim(Math.round(x / (g().colW + g().hueco)), 0, GRID.cols - w), gy: Math.max(0, Math.round(y / (g().fila + g().hueco))) };
    };

    const marca = (tipo: Arrastre["tipo"]) => {
      cajaRef.current?.classList.add("is-arrastra");
      raizRef.current?.classList.add("is-arrastrando");
      document.documentElement.classList.add(tipo === "tam" ? "pa-redimensiona" : "pa-arrastrando");
    };
    const desmarca = () => {
      cajaRef.current?.classList.remove("is-arrastra");
      encajeRef.current?.classList.remove("is-vivo");
      raizRef.current?.classList.remove("is-arrastrando");
      document.documentElement.classList.remove("pa-arrastrando", "pa-redimensiona");
    };

    /** Despues de soltar fuera, el clic que sigue no debe abrir nada. */
    const callaClic = () => {
      const stop = (e: MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
      };
      window.addEventListener("click", stop, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 0);
    };

    /** Guarda las casillas nuevas (y, si toca, widgets añadidos, quitados o cambiados). */
    const guarda = (items: GridItem[], extra?: { add?: WidgetConfig[]; remove?: string[]; replace?: WidgetConfig }) => {
      change((l) => {
        const pos = new Map(items.map((i) => [i.id, i]));
        const quitar = new Set(extra?.remove ?? []);
        let cambio = Boolean(extra?.add?.length || quitar.size || extra?.replace);
        let widgets = l.widgets.filter((w) => !quitar.has(w.id)).map((w) => (extra?.replace && w.id === extra.replace.id ? extra.replace : w));
        if (extra?.add) widgets = widgets.concat(extra.add);
        widgets = widgets.map((w) => {
          const p = pos.get(w.id);
          if (!p || (p.x === w.x && p.y === w.y && p.w === w.w && p.h === w.h)) return w;
          cambio = true;
          return normalizeWidget({ ...w, x: p.x, y: p.y, w: p.w, h: p.h });
        });
        if (!cambio) return l;
        // Guardados en orden de lectura: es el orden en que fluyen en pantallas angostas.
        return { ...l, widgets: widgets.slice().sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0)) };
      });
    };

    const nace = (ids: string[]) => {
      if (!ids.length || reduceMotion()) return;
      setNacen((s) => new Set([...Array.from(s), ...ids]));
      luego(
        () =>
          setNacen((s) => {
            const n = new Set(s);
            ids.forEach((i) => n.delete(i));
            return n;
          }),
        900
      );
    };
    const apaga = (salen: WidgetConfig[]) => {
      if (!salen.length) return;
      const ids = new Set(salen.map((w) => w.id));
      setSalientes((s) => [...s.filter((x) => !ids.has(x.id)), ...salen]);
      luego(() => setSalientes((s) => s.filter((x) => !ids.has(x.id))), reduceMotion() ? 0 : 350);
    };

    // ── escuchar el puntero en toda la ventana mientras dura un arrastre ──────
    const mueve = (a: Arrastre) => (a.tipo === "mover" ? mueveMover(a) : a.tipo === "tam" ? mueveTam(a) : mueveNuevo(a));
    const alMover = (ev: PointerEvent) => {
      const a = arr.current;
      if (!a || (a.tipo !== "nuevo" && ev.pointerId !== a.pid)) return;
      a.px = ev.clientX;
      a.py = ev.clientY;
      mueve(a);
    };
    const alDesplazar = () => {
      const a = arr.current;
      if (a) mueve(a);
    };
    /** Cerca del borde de arriba o de abajo, el panel se desplaza solo. */
    const bordes = () => {
      const a = arr.current;
      if (!a) return;
      const sp = scrollEl.current;
      if (sp) {
        const r = sp === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : sp.getBoundingClientRect();
        const zona = 70;
        let v = 0;
        if (a.py < r.top + zona) v = -(r.top + zona - a.py) / 4;
        else if (a.py > r.bottom - zona) v = (a.py - (r.bottom - zona)) / 4;
        if (v) {
          const antes = sp.scrollTop;
          sp.scrollTop += lim(v, -22, 22);
          if (sp.scrollTop !== antes) mueve(a);
        }
      }
      rafScroll.current = requestAnimationFrame(bordes);
    };
    const destinoScroll = () => (scrollEl.current === document.scrollingElement ? window : scrollEl.current);
    const escucha = () => {
      window.addEventListener("pointermove", alMover);
      window.addEventListener("pointerup", alSoltar);
      window.addEventListener("pointercancel", alSoltar);
      scrollEl.current = scrollParent(cajaRef.current);
      destinoScroll()?.addEventListener("scroll", alDesplazar, { passive: true });
      cancelAnimationFrame(rafScroll.current);
      rafScroll.current = requestAnimationFrame(bordes);
    };
    const deja = () => {
      window.removeEventListener("pointermove", alMover);
      window.removeEventListener("pointerup", alSoltar);
      window.removeEventListener("pointercancel", alSoltar);
      destinoScroll()?.removeEventListener("scroll", alDesplazar);
      cancelAnimationFrame(rafScroll.current);
    };
    function alSoltar(ev: PointerEvent) {
      const a = arr.current;
      if (!a || (a.tipo !== "nuevo" && ev.pointerId !== a.pid)) return;
      deja();
      desmarca();
      arr.current = null;
      const cancela = ev.type === "pointercancel";
      if (a.tipo === "mover") sueltaMover(a, cancela);
      else if (a.tipo === "tam") sueltaTam(a);
      else sueltaNuevo(a, cancela);
    }

    // ── arrastrar un widget por su cabecera ─────────────────────────────────
    const empiezaMover = (id: string, ev: ReactPointerEvent<HTMLElement>) => {
      if (arr.current || !g().wide) return;
      if (ev.pointerType === "mouse" && ev.button !== 0) return;
      if ((ev.target as HTMLElement).closest("[data-no-drag]")) return;
      const el = els.current.get(id);
      const items = actuales();
      const it = items.find((i) => i.id === id);
      if (!el || !it) return;
      ev.preventDefault();
      const r = el.getBoundingClientRect();
      arr.current = { tipo: "mover", id, el, base: clona(items), it: { ...it }, dx: ev.clientX - r.left, dy: ev.clientY - r.top, ult: null, fuera: false, pid: ev.pointerId, px: ev.clientX, py: ev.clientY };
      vivas.current = items;
      setArrastre({ tipo: "mover", id });
      marca("mover");
      encajeRef.current?.classList.add("is-vivo");
      ponEncaje(it);
      escucha();
    };
    function mueveMover(a: Mover) {
      const c = celda(a, a.it.w);
      poner(a.el, "transform", `translate(${c.px.toFixed(1)}px,${c.py.toFixed(1)}px)`);
      if (!dentroDe(a.px, a.py)) {
        // Fuera de la rejilla: todo vuelve a como estaba y el hueco se apaga.
        if (!a.fuera) {
          a.fuera = true;
          a.ult = null;
          encajeRef.current?.classList.remove("is-vivo");
          vivas.current = a.base;
          aplica(a.base, a.id);
        }
        return;
      }
      if (a.fuera) {
        a.fuera = false;
        encajeRef.current?.classList.add("is-vivo");
      }
      if (a.ult && a.ult.x === c.gx && a.ult.y === c.gy) return;
      a.ult = { x: c.gx, y: c.gy };
      const lay = previa(a.base, { ...a.it, x: c.gx, y: c.gy });
      vivas.current = lay;
      aplica(lay, a.id);
      ponEncaje(lay.find((i) => i.id === a.id)!);
    }
    function sueltaMover(a: Mover, cancela: boolean) {
      const w = layoutRef.current?.widgets.find((x) => x.id === a.id);
      let final: GridItem[];
      if (a.fuera || cancela) {
        // Soltado fuera: rebota a su sitio con un resorte mas suelto.
        final = a.base;
        if (muelles.current.bote) a.el.style.setProperty("--pa-muelle", muelles.current.bote);
        setRebota(a.id);
        luego(() => {
          a.el.style.removeProperty("--pa-muelle");
          setRebota((r) => (r === a.id ? null : r));
        }, 1100);
        avisa(`${nombreDe(w)} vuelve a su sitio.`);
      } else {
        // Al soltar, todo flota hacia arriba para no dejar huecos.
        final = compacta(vivas.current ?? a.base, null);
        const f = final.find((i) => i.id === a.id)!;
        avisa(`${nombreDe(w)} colocado en la columna ${f.x + 1}, fila ${f.y + 1}.`);
      }
      vivas.current = null;
      setArrastre(null);
      guarda(final);
    }

    // ── cambiar el tamaño con el tirador de la esquina ──────────────────────
    const empiezaTam = (id: string, ev: ReactPointerEvent<HTMLElement>) => {
      if (arr.current || !g().wide) return;
      if (ev.pointerType === "mouse" && ev.button !== 0) return;
      const el = els.current.get(id);
      const items = actuales();
      const it = items.find((i) => i.id === id);
      const w = layoutRef.current?.widgets.find((x) => x.id === id);
      if (!el || !it || !w) return;
      ev.preventDefault();
      ev.stopPropagation();
      const r = el.getBoundingClientRect();
      arr.current = { tipo: "tam", id, el, base: clona(items), it: { ...it }, min: minSpan(w.chart), offW: r.right - ev.clientX, offH: r.bottom - ev.clientY, ult: null, pid: ev.pointerId, px: ev.clientX, py: ev.clientY };
      vivas.current = items;
      setArrastre({ tipo: "tam", id });
      marca("tam");
      encajeRef.current?.classList.add("is-vivo");
      ponEncaje(it);
      escucha();
    };
    function mueveTam(a: Tam) {
      const caja = cajaRef.current;
      if (!caja) return;
      const r = caja.getBoundingClientRect();
      const left = r.left + px.x(a.it.x);
      const top = r.top + px.y(a.it.y);
      // El widget sigue al puntero sin saltos...
      const pw = Math.min(g().W - px.x(a.it.x), Math.max(g().colW, a.px + a.offW - left));
      const ph = Math.max(g().fila, a.py + a.offH - top);
      poner(a.el, "width", `${pw.toFixed(1)}px`);
      poner(a.el, "height", `${ph.toFixed(1)}px`);
      // ...y el hueco y los vecinos, en pasos de rejilla.
      const gw = lim(Math.round((pw + g().hueco) / (g().colW + g().hueco)), a.min.w, GRID.cols - a.it.x);
      const gh = lim(Math.round((ph + g().hueco) / (g().fila + g().hueco)), a.min.h, GRID.maxRows);
      if (a.ult && a.ult.w === gw && a.ult.h === gh) return;
      a.ult = { w: gw, h: gh };
      const lay = previa(a.base, { ...a.it, w: gw, h: gh });
      vivas.current = lay;
      aplica(lay);
      ponEncaje(lay.find((i) => i.id === a.id)!);
      setTamSpan({ id: a.id, w: gw, h: gh });
    }
    function sueltaTam(a: Tam) {
      const w = layoutRef.current?.widgets.find((x) => x.id === a.id);
      const final = compacta(vivas.current ?? a.base, null);
      const f = final.find((i) => i.id === a.id)!;
      vivas.current = null;
      setArrastre(null);
      setTamSpan(null);
      guarda(final);
      avisa(`${nombreDe(w)}: ${f.w} columnas por ${f.h} filas.`);
    }

    // ── traer un widget nuevo desde la galeria ──────────────────────────────
    const pendFin = () => {
      pend.current = null;
      window.removeEventListener("pointermove", pendMueve);
      window.removeEventListener("pointerup", pendFin);
      window.removeEventListener("pointercancel", pendFin);
    };
    function pendMueve(ev: PointerEvent) {
      const p = pend.current;
      if (!p || ev.pointerId !== p.pid) return;
      if (Math.abs(ev.clientX - p.x0) + Math.abs(ev.clientY - p.y0) <= 6) return;
      pendFin();
      empiezaNuevo(p, ev);
    }
    /** Con el mouse, una tarjeta de la galeria se arrastra al panel; un toque (o el dedo) la abre. */
    const tileDown = (ev: ReactPointerEvent<HTMLElement>, drop: NewWidgetDrop) => {
      if (arr.current || pend.current || !g().wide) return;
      if (ev.pointerType === "touch" || (ev.pointerType === "mouse" && ev.button !== 0)) return;
      pend.current = { drop, x0: ev.clientX, y0: ev.clientY, pid: ev.pointerId, tile: ev.currentTarget.getBoundingClientRect() };
      window.addEventListener("pointermove", pendMueve);
      window.addEventListener("pointerup", pendFin);
      window.addEventListener("pointercancel", pendFin);
    };
    const empiezaNuevo = (p: Pendiente, ev: PointerEvent) => {
      const span = clampSpan(p.drop.chart, p.drop.span);
      const it: GridItem = { id: NUEVO, x: 0, y: 0, w: span.w, h: span.h };
      const dx = Math.min(60, px.w(it.w) / 2);
      const dy = 24;
      const items = actuales();
      arr.current = { tipo: "nuevo", drop: { ...p.drop, span }, base: clona(items), it, dx, dy, ult: null, dentro: false, lay: null, tile: p.tile, pid: p.pid, px: ev.clientX, py: ev.clientY };
      vivas.current = items;
      const widget: WidgetConfig = { id: "fantasma", metric: p.drop.metric, chart: p.drop.chart, ...span, x: 0, y: 0, period: null, title: null, goal: null };
      setFantasma({ widget, w: px.w(it.w), h: px.h(it.h), x: ev.clientX - dx, y: ev.clientY - dy });
      setGalleryDragging(true);
      setArrastre({ tipo: "nuevo", id: NUEVO });
      marca("nuevo");
      escucha();
    };
    function mueveNuevo(a: Nuevo) {
      const f = fantasmaRef.current;
      if (f) f.style.transform = `translate(${(a.px - a.dx).toFixed(1)}px,${(a.py - a.dy).toFixed(1)}px)`;
      if (!dentroDe(a.px, a.py)) {
        if (a.dentro) {
          a.dentro = false;
          a.ult = null;
          a.lay = null;
          encajeRef.current?.classList.remove("is-vivo");
          vivas.current = a.base;
          aplica(a.base);
        }
        return;
      }
      if (!a.dentro) {
        a.dentro = true;
        encajeRef.current?.classList.add("is-vivo");
      }
      const c = celda(a, a.it.w);
      if (a.ult && a.ult.x === c.gx && a.ult.y === c.gy) return;
      a.ult = { x: c.gx, y: c.gy };
      const lay = previa(a.base, { ...a.it, x: c.gx, y: c.gy });
      const sin = lay.filter((i) => i.id !== NUEVO);
      vivas.current = sin;
      aplica(sin);
      const caja = cajaRef.current;
      if (caja) poner(caja, "height", `${(px.y(filas(lay)) - g().hueco).toFixed(1)}px`);
      pintaRejilla(lay);
      ponEncaje(lay.find((i) => i.id === NUEVO)!);
      a.lay = lay;
    }
    function sueltaNuevo(a: Nuevo, cancela: boolean) {
      if (a.dentro && a.lay && !cancela) {
        // Dentro: nace en su hueco y crece.
        const sitio = a.lay.find((i) => i.id === NUEVO)!;
        vivas.current = null;
        agrega(a.drop, sitio, a.lay.filter((i) => i.id !== NUEVO));
        setFantasma(null);
        setGalleryDragging(false);
        setGallery(false);
        setArrastre(null);
        return;
      }
      // Fuera de la rejilla: vuelve a su lugar en la galeria con un rebote y se desvanece.
      vivas.current = null;
      setArrastre(null);
      setGalleryDragging(false);
      aplica(baseRef.current);
      callaClic();
      avisa("Suelta el widget dentro de la rejilla para agregarlo.");
      const f = fantasmaRef.current;
      if (!f || reduceMotion() || !f.animate) {
        setFantasma(null);
        return;
      }
      const actual = f.getBoundingClientRect();
      const dest = a.tile;
      f.style.transform = "none";
      const an = f.animate(
        [
          { transform: `translate(${actual.left}px,${actual.top}px)`, opacity: 1 },
          { transform: `translate(${dest.left + dest.width / 2 - actual.width / 2}px,${dest.top + dest.height / 2 - 24}px) scale(.6)`, opacity: 0 },
        ],
        { duration: 750, easing: muelles.current.bote || "cubic-bezier(.34, 1.56, .64, 1)", fill: "forwards" }
      );
      an.onfinish = () => setFantasma(null);
      luego(() => setFantasma(null), 1200);
    }

    // ── añadir, duplicar, cambiar y quitar ──────────────────────────────────
    /** Agrega un widget en su hueco o, sin hueco, al final (sube hasta donde quepa en la primera columna). */
    function agrega(drop: NewWidgetDrop, sitio: GridItem | null, base?: GridItem[]) {
      const widget = newWidget(drop.metric, drop.chart, drop.span);
      const it: GridItem = sitio ? { id: widget.id, x: sitio.x, y: sitio.y, w: sitio.w, h: sitio.h } : { id: widget.id, x: 0, y: 9999, w: widget.w, h: widget.h };
      const lay = compacta((base ?? anchas()).concat([it]), null);
      const f = lay.find((i) => i.id === widget.id)!;
      guarda(lay, { add: [{ ...widget, x: f.x, y: f.y, w: f.w, h: f.h }] });
      nace([widget.id]);
      avisa(`${nombreDe(widget)} agregado al panel.`);
      // Un acceso directo recién puesto pregunta de inmediato a dónde lleva.
      if (drop.metric === "shortcut") setConfigId(widget.id);
      return widget.id;
    }
    const duplica = (id: string) => {
      const w = layoutRef.current?.widgets.find((x) => x.id === id);
      const items = anchas();
      const o = items.find((i) => i.id === id);
      if (!w || !o) return;
      const copy: WidgetConfig = { ...w, id: newWidget(w.metric).id };
      // La copia queda justo debajo del original; los demas se apartan.
      const lay = compacta(previa(items, { id: copy.id, x: o.x, y: o.y + o.h, w: o.w, h: o.h }), null);
      const f = lay.find((i) => i.id === copy.id)!;
      guarda(lay, { add: [{ ...copy, x: f.x, y: f.y }] });
      nace([copy.id]);
      avisa(`${nombreDe(w)} duplicado.`);
    };
    /** Un cambio desde el editor: si cambia el tamaño, los vecinos se apartan como al usar el tirador. */
    const actualiza = (next: WidgetConfig) => {
      const prev = layoutRef.current?.widgets.find((x) => x.id === next.id);
      if (!prev) return;
      const n = normalizeWidget(next);
      if (n.w === prev.w && n.h === prev.h) {
        guarda([], { replace: n });
        return;
      }
      const items = anchas();
      const o = items.find((i) => i.id === n.id)!;
      const lay = compacta(previa(items, { id: n.id, x: Math.min(o.x, GRID.cols - n.w), y: o.y, w: n.w, h: n.h }), null);
      guarda(lay, { replace: n });
    };
    const quita = (id: string) => {
      const w = layoutRef.current?.widgets.find((x) => x.id === id);
      if (!w) return;
      setConfigId((c) => (c === id ? null : c));
      apaga([w]);
      guarda(compacta(anchas().filter((i) => i.id !== id), null), { remove: [id] });
      avisa(`${nombreDe(w)} quitado.`);
    };

    // ── teclado: flechas para mover y para cambiar el tamaño ────────────────
    const teclaMover = (id: string, ev: ReactKeyboardEvent<HTMLElement>) => {
      if (ev.key === "Delete") {
        ev.preventDefault();
        quita(id);
        return;
      }
      const d = DIRS[ev.key];
      if (!d || arr.current || !g().wide) return;
      ev.preventDefault();
      const items = anchas();
      const it = items.find((i) => i.id === id);
      if (!it) return;
      // Con el teclado el widget se queda donde se dejo (sin flotar).
      const lay = previa(items, { ...it, x: lim(it.x + d[0], 0, GRID.cols - it.w), y: Math.max(0, it.y + d[1]) });
      const f = lay.find((i) => i.id === id)!;
      guarda(lay);
      avisa(`${nombreDe(layoutRef.current?.widgets.find((x) => x.id === id))} en la columna ${f.x + 1}, fila ${f.y + 1}.`);
    };
    const teclaTam = (id: string, ev: ReactKeyboardEvent<HTMLElement>) => {
      if (ev.key === "Delete") {
        ev.preventDefault();
        quita(id);
        return;
      }
      const d = DIRS[ev.key];
      const w = layoutRef.current?.widgets.find((x) => x.id === id);
      if (!d || !w || arr.current || !g().wide) return;
      ev.preventDefault();
      const items = anchas();
      const it = items.find((i) => i.id === id)!;
      const min = minSpan(w.chart);
      const lay = previa(items, { ...it, w: lim(it.w + d[0], min.w, GRID.cols - it.x), h: lim(it.h + d[1], min.h, GRID.maxRows) });
      const f = lay.find((i) => i.id === id)!;
      guarda(lay);
      avisa(`${nombreDe(w)}: ${f.w} columnas por ${f.h} filas.`);
    };

    // ── volver al original: cada widget vuela a su sitio; se guarda recién con «Listo» ────
    const restablece = () => {
      const meta = placeLayout({ ...defaults, widgets: defaults.widgets.filter((w) => allowedRef.current(METRIC_BY_ID.get(w.metric)!)) });
      const antes = layoutRef.current?.widgets ?? [];
      const ids = new Set(meta.widgets.map((w) => w.id));
      apaga(antes.filter((w) => !ids.has(w.id)));
      nace(meta.widgets.filter((w) => !antes.some((x) => x.id === w.id)).map((w) => w.id));
      setLayout(meta);
      setConfigId(null);
      avisa("Panel original. Presiona Listo para guardarlo.");
    };

    /** Al terminar: suelta lo que quede escuchando. */
    const limpia = () => {
      deja();
      pendFin();
      desmarca();
      relojes.current.forEach(clearTimeout);
      relojes.current.clear();
    };

    return { px, aplica, actuales, empiezaMover, empiezaTam, tileDown, teclaMover, teclaTam, agrega, duplica, actualiza, quita, restablece, limpia };
  }, [change, defaults]);

  useEffect(() => () => motor.limpia(), [motor]);

  const register = useCallback((id: string, el: HTMLElement | null) => {
    if (el) els.current.set(id, el);
    else els.current.delete(id);
  }, []);

  // -------------------------------------------------------------------------
  // Medidas, posiciones y la entrada
  // -------------------------------------------------------------------------

  const hayCaja = layout !== null;
  const base = useMemo(() => {
    if (!layout) return [] as GridItem[];
    const items = layout.widgets.map(itemOf);
    return modo.wide ? items : narrowLayout(items, GRID.cols, modo.half);
  }, [layout, modo]);
  baseRef.current = base;

  // Los resortes salen de un calculo: se hace una vez, en el navegador.
  useLayoutEffect(() => {
    muelles.current = { mov: muelle(190, 16), bote: muelle(120, 8.5) };
    raizRef.current?.style.setProperty("--pa-muelle", muelles.current.mov);
  }, []);

  // El ancho de la caja decide la rejilla. Al cambiar el ancho de la ventana no hay vuelos: todo se recoloca de golpe.
  useLayoutEffect(() => {
    const caja = cajaRef.current;
    if (!caja) return;
    const mide = () => {
      const W = caja.clientWidth;
      if (!W) return;
      const colW = (W - (GRID.cols - 1) * GRID.gapPx) / GRID.cols;
      const wide = W >= GRID.wideFrom;
      const half = W >= 240;
      const cambia = Math.abs(colW - geo.current.colW) >= 0.5;
      geo.current = { W, colW, fila: GRID.rowPx, hueco: GRID.gapPx, wide, half };
      setModo((m) => (m.wide === wide && m.half === half ? m : { wide, half }));
      if (cambia && !arr.current) {
        const cont = contRef.current;
        cont?.classList.add("is-mide");
        motor.aplica(baseRef.current);
        void cont?.offsetWidth;
        requestAnimationFrame(() => requestAnimationFrame(() => cont?.classList.remove("is-mide")));
      }
    };
    mide();
    const ro = new ResizeObserver(mide);
    ro.observe(caja);
    return () => ro.disconnect();
  }, [hayCaja, motor]);

  // Despues de cada dibujo, cada widget a su sitio (el cache evita escribir lo que no cambio).
  useLayoutEffect(() => {
    const a = arr.current;
    motor.aplica(motor.actuales(), a?.tipo === "mover" ? a.id : null);
  });

  // La primera vez, los widgets suben en escalera.
  const entro = useRef(false);
  useLayoutEffect(() => {
    if (!layout || entro.current) return;
    entro.current = true;
    if (reduceMotion()) return;
    const raiz = raizRef.current;
    raiz?.classList.add("is-entra");
    const t = setTimeout(() => raiz?.classList.remove("is-entra"), 1700);
    return () => clearTimeout(t);
  }, [layout]);

  // -------------------------------------------------------------------------
  // Datos: un pedido por periodo, solo con las metricas que faltan
  // -------------------------------------------------------------------------

  const today = chileDateString(new Date());
  const period = layout?.period ?? defaults.period;
  const range = useMemo(() => resolvePeriod(period, offset, today), [period, offset, today]);
  const effective = useCallback((w: WidgetConfig) => (w.period ? { period: w.period, offset: 0 } : { period, offset }), [period, offset]);

  useEffect(() => {
    if (!layout) return;
    const groups = new Map<string, { period: PeriodKey; offset: number; filters: WidgetFilters | null; metrics: Set<string> }>();
    for (const w of layout.widgets) {
      // Las herramientas (archivos, acceso directo) no piden datos al servidor.
      if (!METRIC_BY_ID.has(w.metric) || isTool(w.metric)) continue;
      const e = effective(w);
      // Cada combinación de filtros es su propio pedido (y su propia entrada en la cache).
      const key = cacheKey(e.period, e.offset) + filterKey(w.filters);
      if (!groups.has(key)) groups.set(key, { ...e, filters: w.filters ?? null, metrics: new Set() });
      groups.get(key)!.metrics.add(w.metric);
    }
    for (const [key, g] of Array.from(groups)) {
      const missing = Array.from(g.metrics).filter((id) => !cache[key]?.[id] && !inFlight.current.has(`${key}|${id}`));
      if (!missing.length) continue;
      missing.forEach((id) => inFlight.current.add(`${key}|${id}`));
      const qs = new URLSearchParams({ scope, period: g.period, offset: String(g.offset), metrics: missing.join(",") });
      if (g.filters?.clinicId) qs.set("sede", g.filters.clinicId);
      if (g.filters?.doctorId) qs.set("profesional", g.filters.doctorId);
      if (g.filters?.stageId) qs.set("etapa", g.filters.stageId);
      fetch(`/api/dashboard/widgets?${qs}`, { cache: "no-store" })
        .then((res) => res.json())
        .then((json) => {
          if (!json.ok) throw new Error(json.error);
          setFetchError(null);
          setCache((c) => ({ ...c, [key]: { ...c[key], ...json.data.metrics } }));
        })
        .catch((err) => {
          setFetchError(err instanceof Error && err.message !== "Failed to fetch" ? err.message : "No pudimos cargar los datos. Revisa tu conexión.");
          const failed = Object.fromEntries(missing.map((id) => [id, { error: "No se pudo cargar." }]));
          setCache((c) => ({ ...c, [key]: { ...c[key], ...failed } }));
        })
        .finally(() => {
          missing.forEach((id) => inFlight.current.delete(`${key}|${id}`));
        });
    }
  }, [layout, cache, effective, scope]);

  // Los datos se actualizan solos: cada cierto tiempo y al volver a la pestaña. No mientras se edita.
  const lastRefresh = useRef(Date.now());
  const refresh = useCallback(() => {
    lastRefresh.current = Date.now();
    setCache({});
  }, []);
  useEffect(() => {
    const tick = (after: number) => () => {
      if (document.visibilityState === "visible" && !editingRef.current && Date.now() - lastRefresh.current >= after) refresh();
    };
    const onReturn = tick(RETURN_MS);
    const timer = setInterval(tick(REFRESH_MS - 1000), REFRESH_MS);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [refresh]);

  /**
   * Mientras llegan los datos de otro periodo, el widget sigue mostrando los ultimos que tuvo: asi
   * las cifras cuentan del valor anterior al nuevo y los graficos se redibujan sin pasar por el esqueleto.
   * Si una actualización falla, se queda con los últimos datos del mismo periodo (el aviso va arriba).
   */
  const shown = useRef(new Map<string, { from: string; data: WidgetData }>());
  const dataFor = (w: WidgetConfig): WidgetData => {
    const e = effective(w);
    const from = cacheKey(e.period, e.offset) + filterKey(w.filters);
    const fresh = cache[from]?.[w.metric];
    const key = `${w.id}|${w.metric}`;
    const last = shown.current.get(key);
    if (fresh === undefined) return last?.data;
    if ("error" in fresh) return last?.from === from ? last.data : fresh;
    shown.current.set(key, { from, data: fresh });
    return fresh;
  };

  // -------------------------------------------------------------------------
  // Modo edición
  // -------------------------------------------------------------------------

  const startEdit = () => {
    if (!layout) return;
    original.current = layout;
    contentChanged.current = false;
    editingRef.current = true;
    setEditError(null);
    setEditing(true);
  };
  const closeEdit = () => {
    editingRef.current = false;
    setEditing(false);
    setEditError(null);
    setGallery(false);
    setConfigId(null);
  };
  const cancelEdit = () => {
    const before = original.current;
    closeEdit();
    if (!before) return;
    setSalientes([]);
    setLayout(before);
    if (contentChanged.current) persist(before);
  };
  const finishEdit = async () => {
    const next = layoutRef.current;
    if (!next || !original.current) return;
    if (igual(next, original.current) && !contentChanged.current) return closeEdit();
    clearTimeout(saveTimer.current);
    setGallery(false);
    setConfigId(null);
    setFinishing(true);
    setEditError(null);
    // El original tal cual no se guarda como propio: así recibe las mejoras que se le hagan después.
    const isOriginal = igual(next, placeLayout(defaults));
    try {
      const res = await fetch(api, isOriginal ? { method: "DELETE" } : { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error);
      setSaveState("saved");
      closeEdit();
    } catch (e) {
      const why = e instanceof Error && e.message && e.message !== "Failed to fetch" ? e.message : "Revisa tu conexión.";
      setEditError(`No se pudo guardar tu Inicio. ${why} Tus cambios siguen aquí.`);
    } finally {
      setFinishing(false);
    }
  };

  // Con cambios sin guardar, salir a otra pantalla pregunta primero.
  const dirty = editing && layout !== null && original.current !== null && !igual(layout, original.current);
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onLink = (e: MouseEvent) => {
      const link = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.target === "_blank" || link.origin !== window.location.origin || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const to = link.pathname + link.search;
      void confirm({ title: "¿Salir sin guardar?", message: "Los cambios que hiciste en tu Inicio se van a perder.", confirmLabel: "Salir sin guardar", cancelLabel: "Seguir editando", tone: "danger" }).then((ok) => ok && router.push(to));
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onLink, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onLink, true);
    };
  }, [dirty, confirm, router]);

  // -------------------------------------------------------------------------
  // Vista
  // -------------------------------------------------------------------------

  const todayLabel = capFirst(new Date().toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long" }));
  const configWidget = layout?.widgets.find((w) => w.id === configId) ?? null;
  const inUse = useMemo(() => new Set(layout?.widgets.map((w) => w.metric) ?? []), [layout]);
  const porId = useMemo(() => new Map(base.map((i) => [i.id, i])), [base]);
  const fantasmaDef = fantasma ? METRIC_BY_ID.get(fantasma.widget.metric) : undefined;

  const addFromGallery = (drop: NewWidgetDrop) => {
    const id = motor.agrega(drop, null);
    setGallery(false);
    setTimeout(() => document.getElementById(`widget-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 150);
  };

  const card = (w: WidgetConfig, i: number, leaving = false) => {
    const p = porId.get(w.id);
    const tam = tamSpan?.id === w.id ? tamSpan : null;
    return (
      <WidgetCard
        key={w.id}
        widget={w}
        w={tam?.w ?? p?.w ?? w.w}
        h={tam?.h ?? p?.h ?? w.h}
        data={dataFor(w)}
        period={effective(w).period}
        k={Math.min(i, 12)}
        editing={editing && !finishing}
        movable={modo.wide && editing && !finishing}
        moving={arrastre?.tipo === "mover" && arrastre.id === w.id}
        resizing={arrastre?.tipo === "tam" && arrastre.id === w.id}
        born={nacen.has(w.id)}
        leaving={leaving}
        bouncing={rebota === w.id}
        register={register}
        onGripDown={motor.empiezaMover}
        onHandleDown={motor.empiezaTam}
        onGripKey={motor.teclaMover}
        onHandleKey={motor.teclaTam}
        onRemove={motor.quita}
        onConfigure={setConfigId}
        onUpdate={parche}
      />
    );
  };

  return (
    <View label={scope === "crm" ? "Inicio del CRM" : "Vista general"} wide>
      <PageHead
        tag={<>{todayLabel}{clinicName ? <span className="max-sm:hidden">· {clinicName}</span> : null}</>}
        title={scope === "crm" ? "Inicio del" : "Vista"}
        accent={scope === "crm" ? "CRM" : "general"}
        lead={
          scope === "crm"
            ? "Lo comercial de un vistazo. Con «Editar» lo armas a tu manera."
            : "Tu clínica de un vistazo. Con «Editar» lo armas a tu manera."
        }
        actions={
          layout && !editing ? (
            <button type="button" onClick={startEdit} className={btnClass("quiet", "sm")}>
              <Pencil className="h-4 w-4" strokeWidth={1.8} />
              Editar
            </button>
          ) : null
        }
      />

      {editing ? (
        <div role="region" aria-label="Modo edición" className="zs-glass-strong sticky top-2 z-30 flex flex-wrap items-center gap-2 rounded-[24px] px-4 py-3">
          <div className="mr-auto min-w-0">
            <b className="block font-display text-[15px] font-bold text-slate-900">Editando tu Inicio</b>
            <span className="block text-[12.5px] text-slate-500">{modo.wide ? "Arrastra desde los seis puntos. La esquina cambia el tamaño." : "Agrega, quita o ajusta. Para mover, usa una pantalla más ancha."}</span>
          </div>
          <button type="button" onClick={() => setGallery(true)} disabled={finishing} className={btnClass("quiet", "sm")}>
            <Plus className="h-4 w-4" strokeWidth={2.2} />
            Añadir widget
          </button>
          <button type="button" onClick={motor.restablece} disabled={finishing} className={btnClass("quiet", "sm")}>
            <RotateCcw className="h-4 w-4" strokeWidth={1.8} />
            Volver al original
          </button>
          <button type="button" onClick={cancelEdit} disabled={finishing} className={btnClass("quiet", "sm")}>
            Cancelar
          </button>
          <button type="button" onClick={() => void finishEdit()} disabled={finishing} className={btnClass("primary", "sm")}>
            <Check className="h-4 w-4" strokeWidth={2.4} />
            {finishing ? "Guardando…" : "Listo"}
          </button>
          {editError ? <p role="alert" className="basis-full text-[13px] text-[#b91c1c]">{editError}</p> : null}
        </div>
      ) : null}

      {/* Filtros del periodo en una sola fila, arriba de los graficos. */}
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          label="Periodo"
          items={PERIODS.map((p) => ({ id: p, label: PERIOD_LABEL[p] }))}
          value={period}
          onChange={(p) => {
            setOffset(0);
            change((l) => ({ ...l, period: p }));
          }}
        />
        <div className="zs-glass inline-flex items-center gap-1 rounded-full p-[5px]">
          <button
            type="button"
            onClick={() => setOffset((o) => Math.max(OFFSET_MIN, o - 1))}
            className="zs-press grid h-[38px] w-[38px] place-items-center rounded-full text-slate-600 transition-colors duration-200 hover:bg-white hover:text-slate-900"
            aria-label="Periodo anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[150px] px-1 text-center font-display text-sm font-semibold text-slate-900" aria-live="polite">
            {range.label}
          </span>
          <button
            type="button"
            onClick={() => setOffset((o) => Math.min(OFFSET_MAX, o + 1))}
            className="zs-press grid h-[38px] w-[38px] place-items-center rounded-full text-slate-600 transition-colors duration-200 hover:bg-white hover:text-slate-900"
            aria-label="Periodo siguiente"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        {offset !== 0 ? (
          <button type="button" onClick={() => setOffset(0)} className={btnClass("quiet", "sm")}>
            Volver al actual
          </button>
        ) : null}
        <span className="ml-auto" role="status">
          {saveState === "saving" ? (
            <span className="text-xs text-slate-500">Guardando…</span>
          ) : saveState === "saved" ? (
            <span className="pa-ok">
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M3.8 8.4l2.8 2.8L12.2 5.4" pathLength={1} />
              </svg>
              Cambios guardados
            </span>
          ) : saveState === "error" ? (
            <span className="text-xs text-[#b91c1c]">No se pudo guardar</span>
          ) : null}
        </span>
      </div>

      {loadError ? <Notice tone="err">{loadError} Te mostramos el panel por defecto.</Notice> : null}
      {fetchError ? (
        <Notice tone="err">
          {fetchError}{" "}
          <button type="button" className="font-semibold underline" onClick={() => { setFetchError(null); refresh(); }}>
            Reintentar
          </button>
        </Notice>
      ) : null}
      {!layout ? <Loading label="Cargando tu panel…" shape="cards" /> : null}

      {layout && !layout.widgets.length && !editing ? (
        <EmptyState title="Tu Inicio está vacío">Presiona «Editar» para agregar lo que quieras ver.</EmptyState>
      ) : null}

      <div ref={raizRef} className={editing ? "pa-escena is-edita" : "pa-escena"}>
        {layout ? (
          <div ref={cajaRef} className="pa-caja">
            <svg ref={rejillaRef} className="pa-rejilla" aria-hidden="true" />
            <i ref={encajeRef} className="pa-encaje" aria-hidden="true" />
            <button ref={vacioRef} type="button" className="pa-vacio" tabIndex={-1} aria-hidden="true" onClick={() => setGallery(true)}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 6v12M6 12h12" />
              </svg>
              Arrastra un widget aquí
            </button>
            <div ref={contRef} className="pa-widgets" role="list" aria-label="Widgets del panel">
              {/* Una sola lista: el que se quita sigue siendo el mismo elemento mientras se apaga. */}
              {[...layout.widgets, ...salientes].map((w, i) => card(w, i, i >= layout.widgets.length))}
            </div>
          </div>
        ) : null}
        <p ref={vivoRef} className="sr-only" role="status" aria-live="polite" />
      </div>

      {configWidget ? (
        <WidgetEditor
          scope={scope}
          allowed={allowed}
          widget={configWidget}
          data={dataFor(configWidget)}
          periodLabel={range.label}
          onChange={motor.actualiza}
          onDuplicate={() => motor.duplica(configWidget.id)}
          onRemove={() => motor.quita(configWidget.id)}
          onClose={() => setConfigId(null)}
        />
      ) : null}

      {gallery ? (
        <WidgetGallery
          allowed={allowed}
          inUse={inUse}
          hidden={galleryDragging}
          canDrag={modo.wide}
          onAdd={addFromGallery}
          onClose={() => setGallery(false)}
          onTileDown={motor.tileDown}
        />
      ) : null}

      {fantasma && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={fantasmaRef}
              className="pa-w pa-fantasma is-mueve"
              style={
                {
                  width: fantasma.w,
                  height: fantasma.h,
                  transform: `translate(${fantasma.x}px,${fantasma.y}px)`,
                  "--pa-muelle": muelles.current.mov || undefined,
                } as CSSProperties
              }
              aria-hidden="true"
            >
              <StaticFace widget={fantasma.widget} data={fantasmaDef ? sampleResult(fantasmaDef) : undefined} period="month" />
            </div>,
            document.body
          )
        : null}
    </View>
  );
}
