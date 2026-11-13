"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Bell, Building2, CalendarOff, Check, ChevronsUpDown, LogOut, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun, UserCircle } from "lucide-react";
import { isModuleActive } from "@/lib/navigation";
import { Avatar, IconButton, NavGroup, NavItem, SearchTrigger, cn, formatCLP } from "@/presentation/ui";
import SharedSessionSwitcher from "@/presentation/common/SharedSessionSwitcher";
import { iconFor } from "./icons";
import { chileTime } from "./format";
import { ROLE_LABEL, type useShell } from "./useShell";

type Shell = ReturnType<typeof useShell>;

/** Contenido de la barra lateral. Se usa en escritorio y en el panel "Más" del celular. */
export default function SidebarContent({
  shell,
  collapsed = false,
  onToggleCollapsed,
  onOpenSearch,
  onNavigate,
}: {
  shell: Shell;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onOpenSearch: () => void;
  onNavigate?: () => void;
}) {
  const pathname = usePathname() ?? "";
  const { profile, modules, summary } = shell;
  const counters = summary?.counters;
  const daily = modules.filter((m) => m.group === "diario");
  const admin = modules.filter((m) => m.group === "administracion");
  const name = profile ? `${profile.firstName} ${profile.lastName}`.trim() || profile.email : "";

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-3">
      <div className={cn("flex items-center gap-2.5 px-1 pt-1", collapsed && "flex-col")}>
        <a href="/inicio" className="flex items-center gap-2.5" aria-label="Zensya, ir al inicio" onClick={onNavigate}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent font-display text-lg font-extrabold text-on-accent">z</span>
          {!collapsed ? <span className="font-display text-lg font-bold text-ink">Zensya</span> : null}
        </a>
        {onToggleCollapsed ? (
          <IconButton
            icon={collapsed ? PanelLeftOpen : PanelLeftClose}
            label={collapsed ? "Mostrar el menú completo" : "Achicar el menú"}
            size="sm"
            onClick={onToggleCollapsed}
            className={cn(!collapsed && "ml-auto")}
          />
        ) : null}
      </div>

      <ClinicSelector shell={shell} collapsed={collapsed} />

      {collapsed ? (
        <IconButton icon={Search} label="Buscar (Ctrl + K)" variant="secondary" onClick={onOpenSearch} className="mx-auto" />
      ) : (
        <SearchTrigger onClick={onOpenSearch} />
      )}

      <nav aria-label="Menú principal" className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        {!profile ? (
          <div className="space-y-2 pt-2" aria-hidden>
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="zs-skeleton h-11 rounded-full" />
            ))}
          </div>
        ) : (
          <>
            <NavGroup>
              {daily.map((m) => (
                <NavItem
                  key={m.key}
                  href={m.href}
                  label={m.label}
                  icon={iconFor(m.icon)}
                  active={isModuleActive(m, pathname)}
                  count={m.counter ? counters?.[m.counter] : undefined}
                  countTone={m.counterTone}
                  collapsed={collapsed}
                  onClick={onNavigate}
                />
              ))}
            </NavGroup>
            {admin.length ? (
              <NavGroup title={collapsed ? undefined : "Administración"}>
                {collapsed ? <div className="my-2 border-t border-line" /> : null}
                {admin.map((m) => (
                  <NavItem
                    key={m.key}
                    href={m.href}
                    label={m.label}
                    icon={iconFor(m.icon)}
                    active={isModuleActive(m, pathname)}
                    count={m.counter ? counters?.[m.counter] : undefined}
                    countTone={m.counterTone}
                    collapsed={collapsed}
                    onClick={onNavigate}
                  />
                ))}
              </NavGroup>
            ) : null}
          </>
        )}
      </nav>

      {!collapsed && summary && (summary.progress?.total || summary.cash) ? <TodayWidget summary={summary} longMenu={daily.length + admin.length > 9} /> : null}

      <div className="border-t border-line pt-2">
        <SharedSessionSwitcher collapsed={collapsed} />
        <PersonMenu name={name} role={profile ? profile.accessProfile?.name ?? ROLE_LABEL[profile.role] ?? "" : ""} image={profile?.image ?? null} collapsed={collapsed} />
      </div>
    </div>
  );
}

/**
 * Widget fijo "Hoy": atendidos (con próximo paciente o en box ahora) y caja del día en una sola tarjeta.
 * En pantallas bajas se oculta para que el menú quepa completo.
 */
/** QA sesión 10: con un menú largo (Administrador) el cuadro solo aparece en pantallas altas, para no tapar Equipo ni Configuración. */
function TodayWidget({ summary, longMenu }: { summary: NonNullable<Shell["summary"]>; longMenu: boolean }) {
  const p = summary.progress;
  const pct = p && p.total ? Math.round((p.seen / p.total) * 100) : 0;
  const detail = summary.nextAppointment
    ? `Próximo: ${chileTime(summary.nextAppointment.startAt)} · ${summary.nextAppointment.patientShortName}`
    : p?.inBoxNow
      ? `${p.inBoxNow} en box ahora`
      : null;
  return (
    <div className={cn("hidden rounded-xl border border-line bg-surface p-3 shadow-card", longMenu ? "[@media(min-height:1000px)]:block" : "[@media(min-height:780px)]:block")}>
      {p && p.total > 0 ? (
        <a href="/agenda" className="block rounded-md hover:bg-surface-2/60">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-ink-2">Atendidos hoy</span>
            <span className="font-display text-base font-bold tabular-nums text-ink">
              {p.seen}
              <span className="font-sans text-xs font-normal text-ink-3"> / {p.total}</span>
            </span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={p.seen} aria-valuemin={0} aria-valuemax={p.total} aria-label="Atendidos hoy">
            <div className="h-full rounded-full bg-accent transition-[width] duration-slow ease-spring" style={{ width: `${pct}%` }} />
          </div>
          {detail ? <p className="mt-1 truncate text-xs text-ink-3">{detail}</p> : null}
        </a>
      ) : null}
      {summary.cash ? (
        <a href="/caja" className={cn("flex items-baseline justify-between gap-2 rounded-md hover:bg-surface-2/60", p && p.total > 0 && "mt-2.5 border-t border-line pt-2.5")}>
          <span className="text-xs font-medium text-ink-2">
            Caja del día
            {summary.cash.pendingCount ? <span className="block text-ink-3">{summary.cash.pendingCount} por cobrar hoy</span> : null}
          </span>
          <span className="font-display text-base font-bold tabular-nums text-ink">{formatCLP(summary.cash.net)}</span>
        </a>
      ) : null}
    </div>
  );
}

function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

/** Selector de sede: con una sola sede es solo texto; con varias, una lista. */
function ClinicSelector({ shell, collapsed }: { shell: Shell; collapsed: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useOutside(open, () => setOpen(false));
  const { activeClinic, clinics, changeClinic } = shell;
  const many = clinics.length > 1;
  const label = activeClinic?.name ?? "Sede";
  const city = activeClinic?.city;

  if (collapsed) {
    return (
      <span className="mx-auto flex h-9 w-9 items-center justify-center rounded-xl bg-surface-2 text-ink-2" title={`Sede: ${label}`}>
        <Building2 className="h-4 w-4" aria-hidden />
      </span>
    );
  }

  const body = (
    <>
      <Building2 className="h-4 w-4 shrink-0 text-ink-3" aria-hidden />
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-2xs font-semibold uppercase tracking-wide text-ink-3">Sede</span>
        <span className="block truncate text-sm font-semibold text-ink">
          {label}
          {city ? <span className="font-normal text-ink-2"> · {city}</span> : null}
        </span>
      </span>
      {many ? <ChevronsUpDown className="h-4 w-4 shrink-0 text-ink-3" aria-hidden /> : null}
    </>
  );

  if (!many) return <div className="flex min-h-[52px] items-center gap-2.5 rounded-xl border border-line bg-surface-2/60 px-3">{body}</div>;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-[52px] w-full items-center gap-2.5 rounded-xl border border-line bg-surface px-3 transition-colors hover:bg-surface-2"
      >
        {body}
      </button>
      {open ? (
        <ul role="listbox" aria-label="Elegir sede" className="absolute inset-x-0 top-full z-[60] mt-1.5 overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-pop animate-pop">
          {clinics.map((c) => {
            const active = c.id === activeClinic?.id;
            return (
              <li key={c.id} role="option" aria-selected={active}>
                <button
                  type="button"
                  onClick={() => (active ? setOpen(false) : void changeClinic(c.id))}
                  className={cn("flex min-h-[44px] w-full items-center gap-2 rounded-md px-3 text-left text-sm", active ? "bg-accent-soft text-accent-strong" : "text-ink hover:bg-surface-2")}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {c.name}
                    {c.city ? <span className="text-ink-3"> · {c.city}</span> : null}
                  </span>
                  {active ? <Check className="h-4 w-4" aria-hidden /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

/** Menú de la persona: Mi cuenta, Mis vacaciones, Notificaciones y Cerrar sesión. */
function PersonMenu({ name, role, image, collapsed }: { name: string; role: string; image: string | null; collapsed: boolean }) {
  const [open, setOpen] = useState(false);
  // QA sesión 10: el modo oscuro también para el equipo (se recuerda en este navegador; ver layout.tsx).
  const [dark, setDark] = useState(false);
  useEffect(() => {
    setDark(document.documentElement.dataset.theme === "dark");
  }, [open]);
  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.dataset.theme = next ? "dark" : "light";
    try {
      window.localStorage.setItem("zs-theme", next ? "dark" : "light");
    } catch {}
  };
  const ref = useOutside(open, () => setOpen(false));
  const item = "flex min-h-[44px] w-full items-center gap-2.5 rounded-md px-3 text-left text-sm text-ink hover:bg-surface-2";
  return (
    <div ref={ref} className="relative mt-1">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title={collapsed ? name : undefined}
        className={cn("flex min-h-[52px] w-full items-center gap-2.5 rounded-xl px-2 text-left transition-colors hover:bg-surface-2", collapsed && "justify-center")}
      >
        <Avatar name={name || "?"} src={image} size={36} />
        {!collapsed ? (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-ink">{name || "…"}</span>
            <span className="block truncate text-xs text-ink-3">{role}</span>
          </span>
        ) : null}
      </button>
      {open ? (
        <div role="menu" className="absolute bottom-full left-0 z-[60] mb-1.5 w-60 rounded-xl border border-line bg-surface p-1 shadow-pop animate-pop">
          <a role="menuitem" href="/configuracion" className={item}><UserCircle className="h-4 w-4 text-ink-3" aria-hidden />Mi cuenta</a>
          <a role="menuitem" href="/configuracion?tab=vacaciones" className={item}><CalendarOff className="h-4 w-4 text-ink-3" aria-hidden />Mis vacaciones</a>
          <a role="menuitem" href="/notificaciones" className={item}><Bell className="h-4 w-4 text-ink-3" aria-hidden />Notificaciones</a>
          <button role="menuitemcheckbox" aria-checked={dark} type="button" onClick={toggleTheme} className={item}>
            {dark ? <Sun className="h-4 w-4 text-ink-3" aria-hidden /> : <Moon className="h-4 w-4 text-ink-3" aria-hidden />}
            {dark ? "Modo claro" : "Modo oscuro"}
          </button>
          <div className="my-1 border-t border-line" />
          <form action="/api/auth/logout" method="post">
            <button role="menuitem" type="submit" className={cn(item, "text-danger")}><LogOut className="h-4 w-4" aria-hidden />Cerrar sesión</button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
