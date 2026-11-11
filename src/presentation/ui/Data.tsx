"use client";

import { ChevronRight } from "lucide-react";
import { cn } from "./cn";
import { AsyncContent, type AsyncStatus } from "./States";

export type Column<T> = {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  align?: "left" | "right";
  /** Se oculta en celular (< 640 px). Deja visibles solo las 2 o 3 columnas clave. */
  hideOnMobile?: boolean;
  className?: string;
};

/** Tabla con cabecera fija, filas clicables y los tres estados (cargando, error, vacío). */
export function Table<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  status = "ready",
  empty,
  onRetry,
  caption,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  status?: AsyncStatus;
  empty: React.ReactNode;
  onRetry?: () => void;
  /** Descripción para lectores de pantalla. */
  caption: string;
}) {
  const effective: AsyncStatus = status === "ready" && rows.length === 0 ? "empty" : status;
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      <AsyncContent status={effective} empty={empty} onRetry={onRetry}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">{caption}</caption>
            <thead className="sticky top-0 z-[1] bg-surface-2/80 backdrop-blur">
              <tr>
                {columns.map((c) => (
                  <th
                    key={c.key}
                    scope="col"
                    className={cn("h-10 px-4 text-xs font-semibold uppercase tracking-wide text-ink-3", c.align === "right" ? "text-right" : "text-left", c.hideOnMobile && "hidden sm:table-cell")}
                  >
                    {c.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="zs-stagger divide-y divide-line">
              {rows.map((row, i) => (
                <tr
                  key={rowKey(row)}
                  style={{ ["--i" as string]: Math.min(i, 12) }}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  onKeyDown={onRowClick ? (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onRowClick(row)) : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  className={cn("transition-colors duration-fast", onRowClick && "cursor-pointer hover:bg-surface-2 focus-visible:bg-surface-2")}
                >
                  {columns.map((c) => (
                    <td key={c.key} className={cn("h-14 px-4 text-ink", c.align === "right" && "text-right tabular-nums", c.hideOnMobile && "hidden sm:table-cell", c.className)}>
                      {c.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </AsyncContent>
    </div>
  );
}

/** Iniciales en círculo, con color estable por nombre. */
export function Avatar({ name, size = 36, src }: { name: string; size?: number; src?: string | null }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "?";
  const hues = ["bg-accent-soft text-accent-strong", "bg-success-soft text-success", "bg-warning-soft text-warning", "bg-surface-2 text-ink-2"];
  const hue = hues[name.split("").reduce((a, ch) => a + ch.charCodeAt(0), 0) % hues.length];
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full text-xs font-semibold", hue)} style={{ width: size, height: size }} aria-hidden>
      {initials}
    </span>
  );
}

/** Fila de lista: inicio (avatar/ícono), título, detalle y algo a la derecha. Toda la fila es clicable. */
export function ListRow({
  leading,
  title,
  meta,
  trailing,
  onClick,
  href,
  index = 0,
}: {
  leading?: React.ReactNode;
  title: React.ReactNode;
  meta?: React.ReactNode;
  trailing?: React.ReactNode;
  onClick?: () => void;
  href?: string;
  /** Posición en la lista, para la entrada escalonada. */
  index?: number;
}) {
  const interactive = Boolean(onClick || href);
  const body = (
    <>
      {leading}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-medium text-ink">{title}</div>
        {meta ? <div className="mt-0.5 truncate text-sm text-ink-2">{meta}</div> : null}
      </div>
      {trailing}
      {interactive && !trailing ? <ChevronRight className="h-4 w-4 shrink-0 text-ink-3" aria-hidden /> : null}
    </>
  );
  const cls = cn(
    "flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors duration-fast",
    interactive && "hover:bg-surface-2 focus-visible:bg-surface-2",
  );
  const style = { ["--i" as string]: Math.min(index, 12) };
  if (href) return <a href={href} className={cls} style={style}>{body}</a>;
  if (onClick) return <button type="button" onClick={onClick} className={cls} style={style}>{body}</button>;
  return <div className={cls} style={style}>{body}</div>;
}

/** Contenedor de filas con separadores y entrada escalonada. */
export function List({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("zs-stagger divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card", className)}>{children}</div>;
}
