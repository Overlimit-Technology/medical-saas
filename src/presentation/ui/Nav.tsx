"use client";

import { useEffect, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { MoreHorizontal, Moon, Sun } from "lucide-react";
import { CountBadge } from "./Chip";
import { cn } from "./cn";

/**
 * Piezas visuales de la barra lateral y la barra inferior del celular.
 * La lista de ítems por rol la arma la sesión 3 desde src/lib/navigation.ts (ver arquitectura.md).
 */

export function NavItem({
  href,
  label,
  icon: Icon,
  active,
  count,
  countTone,
  collapsed,
  onClick,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  active?: boolean;
  /** Lo que espera una acción de esta persona. 0 o undefined: no se muestra. */
  count?: number;
  countTone?: "accent" | "danger";
  collapsed?: boolean;
  onClick?: () => void;
}) {
  return (
    <a
      href={href}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      title={collapsed ? label : undefined}
      className={cn(
        "group relative flex h-11 items-center gap-3 rounded-full px-3.5 text-[15px] font-medium transition-colors duration-fast ease-brand",
        active ? "bg-accent-soft text-accent-strong" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
        collapsed && "justify-center px-0",
      )}
    >
      <Icon className={cn("h-[18px] w-[18px] shrink-0", active ? "text-accent-strong" : "text-ink-3 group-hover:text-ink-2")} aria-hidden strokeWidth={2} />
      {!collapsed ? <span className="min-w-0 flex-1 truncate">{label}</span> : null}
      {!collapsed && count ? <CountBadge value={count} tone={countTone} /> : null}
      {collapsed && count ? <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-danger" aria-label={`${count} pendientes`} /> : null}
    </a>
  );
}

export function NavGroup({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      {title ? <p className="px-3.5 pb-1 pt-4 text-xs font-semibold uppercase tracking-wide text-ink-3">{title}</p> : null}
      {children}
    </div>
  );
}

/** Widget fijo de la barra lateral: "Atendidos hoy 7/45", "Caja del día $385.000". */
export function SidebarWidget({ title, value, detail, progress, href }: { title: string; value: string; detail?: string; progress?: number; href?: string }) {
  const body = (
    <>
      <p className="text-xs font-medium text-ink-2">{title}</p>
      <p className="mt-0.5 font-display text-xl font-bold tabular-nums text-ink">{value}</p>
      {progress !== undefined ? (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full rounded-full bg-accent transition-[width] duration-slow ease-spring" style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />
        </div>
      ) : null}
      {detail ? <p className="mt-1.5 text-xs text-ink-3">{detail}</p> : null}
    </>
  );
  const cls = "block rounded-xl border border-line bg-surface p-3.5 shadow-card transition duration-fast hover:border-ink-3/40";
  return href ? <a href={href} className={cls}>{body}</a> : <div className={cls}>{body}</div>;
}

export type TabItem = { href: string; label: string; icon: LucideIcon; active?: boolean; count?: number };

/** Barra inferior del celular: 4 accesos + "Más". Solo visible bajo 768 px. */
export function MobileTabBar({ items, onMore, moreActive }: { items: TabItem[]; onMore: () => void; moreActive?: boolean }) {
  return (
    <nav
      aria-label="Accesos principales"
      className="zs-glass fixed inset-x-0 bottom-0 z-[800] flex border-t border-line pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {items.slice(0, 4).map((it) => (
        <a
          key={it.href}
          href={it.href}
          aria-current={it.active ? "page" : undefined}
          className={cn("relative flex min-h-[60px] flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium", it.active ? "text-accent-strong" : "text-ink-2")}
        >
          <span className={cn("flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-fast", it.active && "bg-accent-soft")}>
            <it.icon className="h-5 w-5" aria-hidden />
          </span>
          {it.label}
          {it.count ? <span className="absolute right-[calc(50%-22px)] top-2 h-2 w-2 rounded-full bg-danger" aria-label={`${it.count} pendientes`} /> : null}
        </a>
      ))}
      <button type="button" onClick={onMore} className={cn("flex min-h-[60px] flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium", moreActive ? "text-accent-strong" : "text-ink-2")}>
        <span className="flex h-7 w-12 items-center justify-center rounded-full">
          <MoreHorizontal className="h-5 w-5" aria-hidden />
        </span>
        Más
      </button>
    </nav>
  );
}

const THEME_KEY = "zs-theme";

/** Cambia entre claro y oscuro. Guarda la elección en este navegador. */
export function ThemeToggle({ className }: { className?: string }) {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(THEME_KEY);
    } catch {}
    const isDark = saved === "dark";
    setDark(isDark);
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
  }, []);
  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.dataset.theme = next ? "dark" : "light";
    try {
      window.localStorage.setItem(THEME_KEY, next ? "dark" : "light");
    } catch {}
  };
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="Modo oscuro"
      onClick={toggle}
      className={cn("flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface text-ink-2 transition-colors duration-fast hover:text-ink", className)}
    >
      {dark ? <Sun className="h-[18px] w-[18px]" aria-hidden /> : <Moon className="h-[18px] w-[18px]" aria-hidden />}
    </button>
  );
}
