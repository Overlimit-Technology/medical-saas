"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent as ReactFocusEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { Building2, Check, ChevronDown, ChevronRight, ChevronsUpDown, LogOut, Search, SlidersHorizontal, type LucideIcon } from "lucide-react";

import { GROUP_LABEL, GROUP_OF, MENU_GROUPS, buildMenu, type MenuGroup, type MenuLayout } from "@/lib/menu";
import { isModuleActive, workspaceForPath, WORKSPACE_HOME, type Workspace } from "@/lib/navigation";
import { ClinicMark } from "@/presentation/common/ClinicBrandTheme";
import { iconFor } from "@/presentation/shell/icons";
import { screenIcon } from "@/presentation/shell/screenIcons";
import MenuEditor from "@/presentation/shell/MenuEditor";
import PrivateModeBoot from "@/presentation/crm/PrivateMode";
import type { useShell } from "@/presentation/shell/useShell";
import SharedSessionSwitcher from "./SharedSessionSwitcher";
import WorkspaceSwitch from "./WorkspaceSwitch";
import { useLiquidBox } from "@/presentation/ui/motion";
import { Skel, btnClass } from "@/presentation/ui/zs";

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

type Shell = ReturnType<typeof useShell>;

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  group: MenuGroup | "pinned";
  workspace: Workspace;
  active: boolean;
  badge: number;
  badgeTone: "accent" | "danger";
};

const groupLabel = (g: NavItem["group"]) => (g === "pinned" ? "Mis accesos" : GROUP_LABEL[g]);
const pathOf = (href: string) => href.split("?")[0];

/** Última pantalla visitada de cada espacio: al volver, se retoma donde se dejó (solo esta pestaña). */
const LAST_KEY = (ws: Workspace) => `zs-ws-last-${ws}`;

/** Curvas del sistema de movimiento (ver globals.css): suave para todo, con rebote solo en iconos. */
const EASE = "[transition-timing-function:cubic-bezier(.22,1,.36,1)]";
const SPRING = "[transition-timing-function:cubic-bezier(.34,1.56,.64,1)]";
const STORAGE_KEY = "zs-sidebar-collapsed";

type Box = { top: number; left: number; width: number; height: number };

/**
 * Texto con su animación de entrada fijada al montar. Si la clase cambiara después (al terminar el
 * cambio de espacio), el navegador repetiría la entrada y la etiqueta parpadearía.
 */
function EnterSpan({ enter, className, style, children, ...rest }: { enter: string; className?: string; style?: CSSProperties; children: ReactNode; "aria-label"?: string }) {
  const [cls] = useState(enter);
  return (
    <span className={cx(cls, className)} style={style} {...rest}>
      {children}
    </span>
  );
}

/**
 * Menu de vidrio flotante. En pantallas de 1024px o mas va fijo a la izquierda y se puede plegar a
 * un riel de iconos (con etiqueta al pasar el mouse). Mas abajo es un cajon que se abre con el boton
 * de la barra superior (ver src/app/(app)/layout.tsx) y se cierra al navegar.
 *
 * Una sola pastilla blanca marca la seccion activa y se desliza hasta la que esta bajo el puntero.
 */
export default function Sidebar({
  shell,
  mobileOpen = false,
  onMobileClose,
  onGlobalSearch,
}: {
  shell: Shell;
  mobileOpen?: boolean;
  onMobileClose?: () => void;
  /** Abre el buscador de pacientes y citas con lo escrito en "Buscar". */
  onGlobalSearch?: () => void;
}) {
  const pathname = usePathname() ?? "";
  const [clinicMenu, setClinicMenu] = useState(false);
  // El menú de sedes se abre desde el nombre de la clínica; va en el body para que el vidrio no lo recorte.
  const [clinicMenuPos, setClinicMenuPos] = useState<{ top: number; left: number } | null>(null);
  const clinicBtnRef = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [query, setQuery] = useState("");
  const [hovered, setHovered] = useState<string | null>(null);
  /** Seccion recien clickeada: se marca al instante, aunque la pagina tarde en cargar. */
  const [pending, setPending] = useState<string | null>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  const [measuredPill, setPill] = useState<Box | null>(null);
  const [tip, setTip] = useState<{ label: string; top: number; left: number } | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // En el cajon del celular el menu siempre va abierto.
  // Modo foco: mientras se atiende un paciente el menú se pliega solo, para darle el ancho a la ficha.
  // Si la persona lo abre, queda abierto hasta salir de la atención (no cambia su preferencia guardada).
  const focusMode = /^\/atenciones\/(?!firmada)[^/]+/.test(pathname);
  const [focusOpen, setFocusOpen] = useState(false);
  useEffect(() => {
    setFocusOpen(false);
  }, [focusMode]);
  const isCollapsed = focusMode ? !focusOpen : collapsed;
  // «Personalizar menú»: se arma aquí mismo, sin tapar la app. null = no se está editando.
  const [draft, setDraft] = useState<MenuLayout | null>(null);
  const [menuBusy, setMenuBusy] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);
  const rail = isCollapsed && !mobileOpen && !draft;

  // Espacio de trabajo (Clínica · CRM): sale de la ruta; al elegir el otro, el menú cambia al tiro
  // (pendingWs) aunque la pantalla nueva tarde en cargar.
  const routeWs = workspaceForPath(pathname);
  const [pendingWs, setPendingWs] = useState<Workspace | null>(null);
  const workspace = pendingWs ?? routeWs;
  // Si la navegación no llega (error, sin acceso), el menú vuelve a ser el de la pantalla actual.
  useEffect(() => {
    if (!pendingWs) return;
    const t = window.setTimeout(() => setPendingWs(null), 10_000);
    return () => window.clearTimeout(t);
  }, [pendingWs]);
  // Dirección del último cambio de menú (para que el nuevo entre desde ese lado); null = sin cambio.
  // Se calcula en el mismo render del cambio (no en un efecto): así los ítems nuevos montan ya con
  // su animación y no se ven un cuadro antes de entrar.
  const [swap, setSwap] = useState<{ dir: 1 | -1; seq: number } | null>(null);
  const [shownWs, setShownWs] = useState(workspace);
  if (shownWs !== workspace) {
    setShownWs(workspace);
    setSwap({ dir: workspace === "crm" ? 1 : -1, seq: (swap?.seq ?? 0) + 1 });
  }
  useEffect(() => {
    if (!swap) return;
    const t = window.setTimeout(() => setSwap(null), 900);
    return () => window.clearTimeout(t);
  }, [swap]);

  useEffect(() => {
    onMobileClose?.();
    setTip(null);
    setPending(null);
    setPendingWs(null);
    try {
      sessionStorage.setItem(LAST_KEY(workspaceForPath(pathname)), pathname);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Recuerda si la persona dejo el menu plegado (solo en este navegador).
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(STORAGE_KEY) === "1");
    } catch {}
  }, []);
  const toggle = (next = !isCollapsed) => {
    setTip(null);
    if (focusMode) {
      setFocusOpen(!next);
      return;
    }
    setCollapsed(next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {}
  };

  const openSearch = () => {
    toggle(false);
    requestAnimationFrame(() => searchRef.current?.focus());
  };

  // Ctrl/Cmd + K abre el buscador de secciones.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openSearch();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const doctor = shell.profile?.role === "DOCTOR";
  const counters = shell.summary?.counters;
  const needle = query.trim().toLowerCase();
  const toItem = (m: (typeof shell.modules)[number], group: NavItem["group"] = GROUP_OF[m.key]): NavItem => ({
    href: m.href,
    // Dentro de su propio menú, la etiqueta corta ("Inicio"); al buscar en todo, la completa.
    label: doctor && m.doctorLabel ? m.doctorLabel : !needle && m.shortLabel ? m.shortLabel : m.label,
    icon: iconFor(m.icon),
    group,
    workspace: m.workspace,
    active: isModuleActive(m, pathname),
    badge: m.counter ? counters?.[m.counter] ?? 0 : 0,
    badgeTone: m.counterTone ?? "accent",
  });
  // La del CRM lleva a la misma Configuración: en el buscador basta una.
  const allItems = shell.modules.filter((m) => m.key !== "crmAjustes").map((m) => toItem(m));
  const view = useMemo(() => (shell.ctx ? buildMenu(shell.ctx, shell.menu) : null), [shell.ctx, shell.menu]);
  // Los accesos fijados se ven en los dos menús (Clínica y CRM), siempre arriba.
  const pinnedItems: NavItem[] = (view?.pinned ?? []).map((p) =>
    p.module
      ? toItem(p.module, "pinned")
      : { href: p.href, label: p.label, icon: screenIcon(p.icon), group: "pinned", workspace, active: !p.href.includes("?") && (pathname === p.href || pathname.startsWith(`${p.href}/`)), badge: 0, badgeTone: "accent" }
  );
  // Notificaciones ya no va en el menú: está en el header, arriba a la derecha (HeaderShortcuts).
  const crmAvailable = allItems.some((i) => i.workspace === "crm");
  const visibleItems = [...pinnedItems, ...(view?.sections ?? []).filter((x) => x.workspace === workspace).flatMap((x) => x.items.map((m) => toItem(m)))];

  // La dirección más específica gana: con «Gastos» fijado, estar en Gastos no marca también Caja.
  const activeHref = [...pinnedItems, ...allItems].filter((i) => i.active).sort((a, b) => b.href.length - a.href.length)[0]?.href ?? null;

  // El buscador encuentra secciones de los dos espacios (escribir "caja" desde el CRM también sirve).
  const shownItems = rail || !needle ? visibleItems : allItems.filter((item) => item.label.toLowerCase().includes(needle));

  const switchWorkspace = (next: Workspace) => {
    if (next === workspace) return;
    let dest = WORKSPACE_HOME[next];
    try {
      // Se retoma la última pantalla solo si es de una sección de ese espacio (una ruta antigua como
      // /interesados redirige al CRM y dejaría el menú de la Clínica sobre una pantalla del CRM).
      const last = sessionStorage.getItem(LAST_KEY(next));
      const known = last && allItems.some((i) => i.workspace === next && (last === i.href || last.startsWith(`${i.href}/`)));
      if (last && known && workspaceForPath(last) === next) dest = last;
    } catch {}
    setTip(null);
    setQuery("");
    setPendingWs(next);
    // Si la pantalla de destino está en el menú nuevo, la pastilla ya va hacia ella.
    setPending(allItems.some((i) => i.href === dest) ? dest : null);
    router.push(dest);
  };

  // La pastilla va a la seccion bajo el puntero o, si no hay, a la activa.
  const target = pending ?? hovered ?? activeHref;
  const selectedHref = pending ?? activeHref;

  // Intencion de hover: la pastilla solo va a una opcion si el puntero se queda ahi un instante.
  // Asi no recorre todo el menu al pasar rapido: avanza opcion por opcion y se queda quieta.
  const HOVER_DWELL = 90;
  const hoverTo = (href: string | null) => {
    window.clearTimeout(hoverTimer.current);
    if (href === null) {
      setHovered(null);
      return;
    }
    hoverTimer.current = window.setTimeout(() => setHovered(href), HOVER_DWELL);
  };
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  useLayoutEffect(() => {
    const nav = navRef.current;
    const el = target ? nav?.querySelector<HTMLElement>(`[data-nav="${target}"]`) : null;
    if (!nav || !el) {
      setPill(null);
      return;
    }
    // offset* y no getBoundingClientRect: no los mueve el deslizamiento de entrada de los ítems
    // (al cambiar de espacio entran con transform y la pastilla quedaría corrida).
    setPill({ top: el.offsetTop, left: el.offsetLeft, width: el.offsetWidth, height: el.offsetHeight });
  }, [target, rail, needle, visibleItems.length, mobileOpen, workspace, shell.menu, draft]);

  // Si el menú no cabe (notebook), se avisa que hay más abajo en vez de cortarlo sin señal.
  const [below, setBelow] = useState(false);
  const checkBelow = useCallback(() => {
    const nav = navRef.current;
    setBelow(Boolean(nav && nav.scrollHeight - nav.clientHeight - nav.scrollTop > 24));
  }, []);
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    checkBelow();
    const ro = new ResizeObserver(checkBelow);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [checkBelow, rail, needle, visibleItems.length, mobileOpen, workspace, shell.menu, draft]);
  // La sección donde está la persona siempre queda a la vista.
  useEffect(() => {
    const el = activeHref ? navRef.current?.querySelector<HTMLElement>(`[data-nav="${activeHref}"]`) : null;
    el?.scrollIntoView({ block: "nearest" });
  }, [activeHref, rail, visibleItems.length, draft]);

  // Al cambiar de seccion la pastilla se estira y se recoge; al pasar el puntero solo se desliza.
  const pill = useLiquidBox(measuredPill, hovered === null);

  const showTip = (label: string) => (e: ReactMouseEvent<HTMLElement> | ReactFocusEvent<HTMLElement>) => {
    if (!rail) return;
    const r = e.currentTarget.getBoundingClientRect();
    setTip({ label, top: r.top + r.height / 2, left: r.right + 14 });
  };
  const hideTip = () => setTip(null);

  // Al cambiar de espacio, cada ítem entra entero (ícono y etiqueta) desde ese lado, en cascada.
  const swapStyle = (index: number) => (swap ? ({ "--n": index, "--dx": swap.dir } as CSSProperties) : undefined);
  // Las etiquetas no repiten su propia entrada mientras el ítem ya entra deslizándose.
  const labelIn = swap ? "" : "zs-label-in";

  const renderItem = (item: NavItem, index: number) => {
    const active = item.href === selectedHref;
    const loading = item.href === pending && pending !== activeHref;
    const Icon = item.icon;
    const badge = item.badge;
    const badgeColor = item.badgeTone === "danger" ? "bg-[#e5484d] text-white" : "bg-accent text-on-accent";
    const enter = (e: ReactMouseEvent<HTMLElement> | ReactFocusEvent<HTMLElement>) => {
      hoverTo(item.href);
      showTip(item.label)(e);
    };
    return (
      <Link
        key={item.href}
        href={item.href}
        data-nav={item.href}
        aria-current={active ? "page" : undefined}
        aria-label={rail ? item.label : undefined}
        onMouseEnter={enter}
        onFocus={enter}
        onBlur={hideTip}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          window.clearTimeout(hoverTimer.current);
          // Una acción sobre la pantalla actual no cambia de ruta: no hay nada que marcar como pendiente.
          if (pathOf(item.href) !== pathname) setPending(item.href);
          setHovered(item.href);
          setTip(null);
          setQuery("");
        }}
        style={swapStyle(index)}
        className={cx(
          "group relative z-[1] flex items-center rounded-full text-[14px] font-medium leading-5 outline-none transition-colors duration-300 focus-visible:ring-2 focus-visible:ring-accent/60",
          rail ? "mx-auto h-11 w-11 shrink-0 justify-center" : "h-11 shrink-0 gap-3 pl-1.5 pr-3 lg:[@media(max-height:820px)]:h-[38px]",
          active || hovered === item.href ? "text-slate-900" : "text-slate-600",
          swap && "zs-ws-swap"
        )}
      >
        <span
          className={cx(
            "relative grid h-8 w-8 shrink-0 place-items-center rounded-full transition-[background-color,color,transform] duration-500",
            SPRING,
            active && "bg-accent text-on-accent shadow-[0_6px_16px_-6px_rgb(var(--rd-accent)/.9)]",
            rail && hovered === item.href && "scale-[1.15]",
            loading && "animate-pulse"
          )}
        >
          <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
          {badge > 0 && rail ? (
            <span className={cx("absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white", item.badgeTone === "danger" ? "bg-[#e5484d]" : "bg-accent-strong")} aria-hidden="true" />
          ) : null}
        </span>
        {!rail ? (
          <>
            <EnterSpan enter={labelIn} className="min-w-0 flex-1 truncate" style={{ "--n": index } as CSSProperties}>
              {item.label}
            </EnterSpan>
            {badge > 0 ? (
              <EnterSpan
                enter={labelIn}
                className={cx("grid h-[22px] min-w-[22px] place-items-center rounded-full px-1.5 text-[11px] font-semibold", badgeColor)}
                style={{ "--n": index } as CSSProperties}
                aria-label={`${badge} pendientes`}
              >
                {badge}
              </EnterSpan>
            ) : null}
          </>
        ) : null}
      </Link>
    );
  };

  const clinicLabel = shell.activeClinic?.name ?? "Zensya";
  const canChangeClinic = shell.clinics.length > 1;
  const editMenu = () => {
    setTip(null);
    setQuery("");
    setMenuError(null);
    setDraft(shell.menu);
  };
  const saveDraft = async () => {
    if (!draft) return;
    setMenuBusy(true);
    setMenuError(null);
    try {
      // Igual al inicial: no se guarda uno propio, así sigue los cambios que haga el administrador al cargo.
      await shell.saveMenu(JSON.stringify(draft) === JSON.stringify(shell.initialMenu) ? null : draft);
      setDraft(null);
    } catch (e) {
      setMenuError(e instanceof Error ? e.message : "No se pudo guardar tu menú.");
    } finally {
      setMenuBusy(false);
    }
  };

  const groups = (["pinned", ...MENU_GROUPS] as const)
    .map((group) => ({ group, items: shownItems.filter((item) => item.group === group) }))
    .filter((g) => g.items.length);
  let counter = 0;

  const brandBlock = (
    <>
      <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-white shadow-[0_6px_18px_-8px_rgba(13,27,42,.35)]">
        <ClinicMark size={28} logoSize={34} />
      </span>
      {!rail && (
        <span className="zs-label-in min-w-0 flex-1">
          <b className="block truncate font-display text-[15.5px] font-bold leading-tight tracking-[-0.3px] text-slate-900">{clinicLabel}</b>
          <small className="flex min-w-0 items-center gap-1 text-[12px] leading-tight text-slate-500">
            <span className="truncate">{shell.activeClinic?.city || "Panel de la clínica"}</span>
            {/* Señal de que el nombre abre el cambio de sede. */}
            {canChangeClinic ? <ChevronsUpDown className="h-3 w-3 shrink-0 text-slate-400 transition-colors group-hover:text-slate-700" strokeWidth={2.4} aria-hidden="true" /> : null}
          </small>
        </span>
      )}
    </>
  );

  function toggleClinicMenu() {
    if (clinicMenu) return setClinicMenu(false);
    const r = clinicBtnRef.current?.getBoundingClientRect();
    if (!r) return;
    hideTip();
    // Plegado: a la derecha del logo. Abierto: justo debajo del nombre.
    setClinicMenuPos(rail ? { top: r.top, left: r.right + 12 } : { top: r.bottom + 8, left: r.left });
    setClinicMenu(true);
  }

  const footerBtn = cx(
    "flex items-center rounded-full text-[14px] font-medium text-slate-600 transition-colors duration-300 hover:bg-white/80 hover:text-slate-900",
    rail ? "mx-auto h-11 w-11 justify-center" : "h-11 w-full gap-3 pl-1.5 pr-3 lg:[@media(max-height:820px)]:h-[38px]"
  );
  const settings = view?.settings ?? null;
  const inSettings = settings !== null && selectedHref === settings.href;
  const SettingsIcon = iconFor(settings?.icon ?? "Settings");

  return (
    <>
      <PrivateModeBoot />
      {mobileOpen ? <div className="fixed inset-0 z-40 bg-[#0d1b2a]/45 backdrop-blur-[2px] lg:hidden" onClick={onMobileClose} aria-hidden="true" /> : null}
      <aside
        className={cx(
          "h-screen shrink-0 p-3 transition-[width,transform] duration-[420ms] max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:z-50 max-lg:w-[min(300px,86vw)]",
          EASE,
          rail ? "lg:w-[92px]" : "lg:w-[284px]",
          mobileOpen ? "" : "max-lg:-translate-x-full"
        )}
        aria-label="Menú principal"
      >
        <div className="zs-glass relative flex h-full flex-col overflow-hidden rounded-[28px] max-lg:!bg-white/[0.96]">
          {/* Brillo turquesa que sube desde abajo, como la luz calida del video de referencia. */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-[radial-gradient(120%_70%_at_50%_100%,rgb(var(--rd-accent)/.30),rgb(var(--rd-accent)/.08)_45%,transparent_75%)]"
          />

          {/* Marca y boton para plegar */}
          <div className={cx("relative flex items-center pt-4", rail ? "flex-col gap-3 px-2" : "gap-2 px-3")}>
            {canChangeClinic ? (
              <button
                ref={clinicBtnRef}
                type="button"
                onClick={toggleClinicMenu}
                onMouseEnter={rail ? showTip("Cambiar sede") : undefined}
                onMouseLeave={rail ? hideTip : undefined}
                className={cx(
                  "group flex min-w-0 items-center rounded-[24px] text-left outline-none transition-colors duration-300 hover:bg-white/70 focus-visible:ring-2 focus-visible:ring-accent/60",
                  rail ? "p-0" : "-m-1.5 flex-1 gap-2 p-1.5 pr-2",
                  clinicMenu && "bg-white/80"
                )}
                aria-haspopup="menu"
                aria-expanded={clinicMenu}
                aria-label={`Sede actual: ${clinicLabel}. Cambiar de sede`}
              >
                {brandBlock}
              </button>
            ) : (
              <Link href="/inicio" className="flex min-w-0 flex-1 items-center gap-3" aria-label="Ir al inicio">
                {brandBlock}
              </Link>
            )}
            <button
              type="button"
              onClick={() => toggle()}
              onMouseEnter={showTip("Expandir")}
              onMouseLeave={hideTip}
              className={cx(
                "grid h-7 w-7 shrink-0 place-items-center rounded-full border border-slate-200/80 bg-white text-slate-600 shadow-sm transition-[transform,border-color,color] duration-500 hover:scale-110 hover:border-accent hover:text-accent-strong max-lg:hidden",
                SPRING,
                rail && "absolute right-1 top-2"
              )}
              aria-label={rail ? "Expandir menú" : "Plegar menú"}
            >
              <ChevronRight className={cx("h-4 w-4 transition-transform duration-500", EASE, !rail && "rotate-180")} strokeWidth={2.2} />
            </button>
          </div>

          {/* Clínica · CRM: junto al cambio de sede. El CRM es otro menú (casi otro software) con su inicio. */}
          {crmAvailable ? (
            <div className={cx("relative mt-3", rail ? "px-2" : "px-3")}>
              <WorkspaceSwitch value={workspace} rail={rail} onChange={switchWorkspace} onTip={showTip} onTipEnd={hideTip} />
            </div>
          ) : !shell.profile ? (
            <div className={cx("relative mt-3", rail ? "px-2" : "px-3")} aria-hidden="true">
              <Skel className={cx("rounded-full", rail ? "mx-auto h-[86px] w-11" : "h-[46px] w-full")} />
            </div>
          ) : null}

          {draft && shell.ctx ? (
            <>
              <div className="relative px-4 pt-4">
                <b className="block font-display text-[16px] font-bold text-slate-900">Personalizar menú</b>
                <p className="mt-0.5 text-[12.5px] leading-snug text-slate-500">Solo cambia el tuyo. Ocultar algo no te quita el permiso.</p>
              </div>
              <div className="sidebar-scrollbar relative mt-3 min-h-0 flex-1 overflow-y-auto px-3 pb-3">
                <MenuEditor ctx={shell.ctx} value={draft} onChange={setDraft} workspace={workspace} />
              </div>
              <div className="relative flex flex-col gap-2 border-t border-white/70 px-3 pb-3 pt-3">
                {menuError ? <p role="alert" className="px-1 text-[12.5px] leading-snug text-[#b91c1c]">{menuError}</p> : null}
                <div className="flex gap-2">
                  <button type="button" onClick={() => setDraft(null)} disabled={menuBusy} className={btnClass("quiet", "sm", "flex-1")}>Cancelar</button>
                  <button type="button" onClick={() => void saveDraft()} disabled={menuBusy} className={btnClass("primary", "sm", "flex-1")}>{menuBusy ? "Guardando…" : "Listo"}</button>
                </div>
                <button type="button" onClick={() => setDraft(shell.initialMenu)} disabled={menuBusy} className="h-8 rounded-full text-[12.5px] font-medium text-slate-600 hover:text-slate-900">
                  Volver al original
                </button>
              </div>
            </>
          ) : (
            <>
          {/* Buscador de secciones (Ctrl + K) */}
          <div className={cx("relative", crmAvailable || !shell.profile ? "mt-3" : "mt-4", rail ? "px-2" : "px-3")}>
            {rail ? (
              <button
                type="button"
                onClick={openSearch}
                onMouseEnter={showTip("Buscar · Ctrl K")}
                onMouseLeave={hideTip}
                className="group mx-auto grid h-11 w-11 place-items-center rounded-full text-slate-600 transition-colors hover:bg-white/80 hover:text-slate-900"
                aria-label="Buscar sección"
              >
                <Search className={cx("h-[18px] w-[18px] transition-transform duration-500 group-hover:scale-[1.18]", SPRING)} strokeWidth={1.8} />
              </button>
            ) : (
              <label className="zs-label-in flex h-10 items-center gap-2 rounded-full border border-white/80 bg-white/70 pl-3 pr-1.5 text-slate-500 shadow-[inset_0_1px_2px_rgba(13,27,42,.06)] transition focus-within:border-accent focus-within:ring-[3px] focus-within:ring-accent/20">
                <Search className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setQuery("");
                    if (e.key === "Enter" && shownItems[0]) {
                      setQuery("");
                      router.push(shownItems[0].href);
                    } else if (e.key === "Enter" && onGlobalSearch) {
                      setQuery("");
                      onGlobalSearch();
                    }
                  }}
                  placeholder="Buscar sección"
                  className="min-w-0 flex-1 bg-transparent text-[13.5px] text-slate-900 outline-none placeholder:text-slate-500"
                  aria-label="Buscar sección"
                />
                <kbd className="max-lg:hidden rounded-full border border-slate-200 bg-white px-2 py-0.5 font-sans text-[10.5px] font-semibold text-slate-500">Ctrl K</kbd>
              </label>
            )}
          </div>

          {/* Secciones */}
          <div className="relative mt-3 flex min-h-0 flex-1 flex-col">
          <nav
            ref={navRef}
            className={cx("sidebar-scrollbar relative flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto scroll-pb-12 pb-3", rail ? "px-2" : "px-3")}
            aria-label="Secciones"
            onMouseLeave={() => {
              hoverTo(null);
              hideTip();
            }}
            onScroll={() => {
              hideTip();
              checkBelow();
            }}
          >
            {pill ? (
              <span
                aria-hidden="true"
                className={cx(
                  "pointer-events-none absolute z-0 rounded-full border border-white bg-white/90 shadow-[0_8px_22px_-10px_rgba(13,27,42,.35)] transition-[top,left,width,height] duration-[260ms]",
                  EASE
                )}
                style={pill}
              />
            ) : null}
            {groups.map(({ group, items }, g) => (
              <div key={group} className={cx("flex flex-col", rail ? "gap-1.5" : "gap-0.5")}>
                {rail ? (
                  g > 0 ? <span className={cx("mx-auto mb-1.5 h-px w-6 bg-slate-300/80", swap && "zs-ws-swap")} style={swapStyle(counter)} aria-hidden="true" /> : null
                ) : (
                  <EnterSpan enter={swap ? "zs-ws-swap" : "zs-label-in"} className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500" style={swapStyle(counter)}>
                    {groupLabel(group)}
                  </EnterSpan>
                )}
                {items.map((item) => renderItem(item, counter++))}
              </div>
            ))}
            {!groups.length && needle ? (
              <div className="px-3 py-3 text-[13px] text-slate-500">
                Ninguna sección se llama así.
                {onGlobalSearch ? (
                  <button type="button" onClick={() => { setQuery(""); onGlobalSearch(); }} className="mt-2 flex items-center gap-2 font-medium text-accent-strong hover:underline">
                    <Search className="h-4 w-4" strokeWidth={1.8} /> Buscar pacientes y citas
                  </button>
                ) : null}
              </div>
            ) : null}
            {/* Mientras se sabe el rol (y por lo tanto las secciones), su esqueleto en vez de un menu vacio. */}
            {!shell.profile ? (
              <div className="zs-skel-wrap flex flex-col gap-1" aria-hidden="true">
                {Array.from({ length: 8 }, (_, i) => (
                  <div key={i} className={cx("flex h-11 items-center gap-3", rail ? "mx-auto" : "pl-1.5")}>
                    <Skel className="h-8 w-8 shrink-0 rounded-full" />
                    {!rail ? <Skel className="h-3" style={{ width: `${[60, 45, 70, 55, 65, 50, 40, 58][i]}%` }} /> : null}
                  </div>
                ))}
              </div>
            ) : null}
          </nav>
          {below ? (
            <div className={cx("pointer-events-none absolute inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-white/90 to-transparent pb-1.5 pt-6", rail ? "px-2" : "px-3")}>
              <button
                type="button"
                onClick={() => navRef.current?.scrollBy({ top: navRef.current.clientHeight * 0.8, behavior: "smooth" })}
                aria-label="Ver más secciones"
                className={cx(
                  "zs-press pointer-events-auto flex h-8 items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-white text-[12.5px] font-semibold text-slate-700 shadow-[0_6px_16px_-8px_rgba(13,27,42,.45)] hover:text-slate-900",
                  rail ? "w-11" : "px-3.5"
                )}
              >
                {rail ? null : "Ver más"}
                <ChevronDown className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>
          ) : null}
          </div>

          {/* Perfil y sesion */}
          <div className={cx("relative flex flex-col gap-0.5 border-t border-white/70 pb-3 pt-3", rail ? "px-2" : "px-3")}>
            {settings ? (
              <Link
                href={settings.href}
                aria-current={inSettings ? "page" : undefined}
                aria-label={rail ? settings.label : undefined}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                  if (pathname !== settings.href) setPending(settings.href);
                  setTip(null);
                  setQuery("");
                }}
                onMouseEnter={showTip(settings.label)}
                onMouseLeave={hideTip}
                className={cx(footerBtn, inSettings && "bg-white/90 text-slate-900 shadow-[0_8px_22px_-10px_rgba(13,27,42,.35)]")}
              >
                <span className={cx("grid h-8 w-8 shrink-0 place-items-center rounded-full", inSettings && "bg-accent text-on-accent shadow-[0_6px_16px_-6px_rgb(var(--rd-accent)/.9)]")}>
                  <SettingsIcon className="h-[18px] w-[18px]" strokeWidth={1.8} />
                </span>
                {!rail && <span className="zs-label-in min-w-0 flex-1 text-left">{settings.label}</span>}
              </Link>
            ) : null}
            {shell.profile ? (
              <button type="button" onClick={editMenu} className={footerBtn} onMouseEnter={showTip("Personalizar menú")} onMouseLeave={hideTip} aria-label="Personalizar menú">
                <span className="grid h-8 w-8 shrink-0 place-items-center">
                  <SlidersHorizontal className="h-[18px] w-[18px]" strokeWidth={1.8} />
                </span>
                {!rail && <span className="zs-label-in min-w-0 flex-1 text-left">Personalizar menú</span>}
              </button>
            ) : null}
            <SharedSessionSwitcher collapsed={rail} />

            <form action="/api/auth/logout" method="post">
              <button type="submit" className={footerBtn} onMouseEnter={showTip("Cerrar sesión")} onMouseLeave={hideTip} aria-label="Cerrar sesión">
                <span className="grid h-8 w-8 shrink-0 place-items-center">
                  <LogOut className="h-[18px] w-[18px]" strokeWidth={1.8} />
                </span>
                {!rail && <span className="zs-label-in min-w-0 flex-1 text-left">Cerrar sesión</span>}
              </button>
            </form>
          </div>
            </>
          )}
        </div>
      </aside>

      {clinicMenu && clinicMenuPos && typeof document !== "undefined"
        ? createPortal(
            <>
              <div className="fixed inset-0 z-[60]" onClick={() => setClinicMenu(false)} aria-hidden="true" />
              <div
                role="menu"
                aria-label="Cambiar de sede"
                className="zs-glass-strong zs-menu-in fixed z-[61] w-[264px] rounded-[20px] p-1.5"
                style={{ top: clinicMenuPos.top, left: clinicMenuPos.left }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setClinicMenu(false);
                    clinicBtnRef.current?.focus();
                  }
                }}
              >
                <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Cambiar de sede</p>
                {shell.clinics.map((c) => {
                  const current = c.id === shell.activeClinic?.id;
                  return (
                    <button
                      key={c.id}
                      role="menuitemradio"
                      aria-checked={current}
                      type="button"
                      autoFocus={current}
                      onClick={() => {
                        setClinicMenu(false);
                        if (!current) void shell.changeClinic(c.id);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-[14px] px-2.5 py-2 text-left outline-none transition-colors hover:bg-white focus-visible:bg-white"
                    >
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent-mist text-accent-strong"><Building2 className="h-4 w-4" strokeWidth={1.8} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-semibold text-slate-900">{c.name}</span>
                        {c.city ? <span className="block truncate text-[12px] text-slate-500">{c.city}</span> : null}
                      </span>
                      {current ? <Check className="h-4 w-4 text-accent-strong" strokeWidth={2.2} /> : null}
                    </button>
                  );
                })}
              </div>
            </>,
            document.body
          )
        : null}

      {/* Etiqueta del riel: va en el body para que el vidrio y el scroll no la recorten. */}
      {tip && typeof document !== "undefined"
        ? createPortal(
            <span
              key={tip.label}
              role="tooltip"
              className="zs-tip pointer-events-none fixed z-[70] whitespace-nowrap rounded-full bg-[#0d1b2a] px-3 py-1.5 text-[12.5px] font-medium text-white shadow-[0_10px_24px_-10px_rgba(13,27,42,.6)] max-lg:hidden"
              style={{ top: tip.top, left: tip.left }}
            >
              {tip.label}
            </span>,
            document.body
          )
        : null}
    </>
  );
}
