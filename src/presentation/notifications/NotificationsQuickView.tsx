"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { Bell, Inbox, Maximize2 } from "lucide-react";
import { btnClass } from "@/presentation/ui/zs";
import NotificationSidebarListItem from "./NotificationSidebarListItem";
import { buildNotificationSidebarSections } from "./internal-alerts.mapper";
import type { NotificationPanelItem } from "./internal-alerts.types";
import { useInternalAlertsFeed } from "./useInternalAlertsFeed";

const FULL_HREF = "/notificaciones";
/** La vista rápida muestra lo último; el historial completo, los filtros y la búsqueda están en la página. */
const QUICK_LIMIT = 8;
const GUTTER = 12;

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");

type Placement = { top: number; right: number; width: number; maxHeight: number };

function QuickSection({
  title,
  items,
  markingIds,
  onMarkAsRead,
  offset = 0,
}: {
  title: string;
  items: NotificationPanelItem[];
  markingIds: string[];
  onMarkAsRead: (alertId: string) => void;
  offset?: number;
}) {
  return (
    <section className="pt-3 first:pt-0">
      <h3 className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">{title}</h3>
      <div className="space-y-1">
        {items.map((item, index) => (
          <NotificationSidebarListItem
            key={item.id}
            item={item}
            isMarking={markingIds.includes(item.id)}
            onMarkAsRead={onMarkAsRead}
            style={{ animationDelay: `${(offset + index) * 35}ms` } as CSSProperties}
          />
        ))}
      </div>
    </section>
  );
}

/**
 * Campana del header con la vista rápida de notificaciones: al apretarla se abre un panel con lo
 * último (primero lo sin leer) y, abajo, el acceso a la página completa. Reemplaza al panel fijo
 * que ocupaba la derecha de la pantalla.
 */
export default function NotificationsQuickView({ compact = false }: { compact?: boolean }) {
  const pathname = usePathname() ?? "";
  const { state, actions } = useInternalAlertsFeed();
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const unread = state.unreadCount;
  const onFullPage = pathname === FULL_HREF || pathname.startsWith(`${FULL_HREF}/`);
  const sections = useMemo(() => buildNotificationSidebarSections(state.alerts, QUICK_LIMIT), [state.alerts]);
  const hasItems = sections.unread.length + sections.recent.length > 0;
  const moreUnread = Math.max(0, unread - sections.unread.length);

  // El panel va en el body (para que ningún vidrio lo recorte), alineado al borde derecho de la
  // campana y sin salirse de la pantalla: en el celular ocupa el ancho completo.
  const measure = useCallback((): Placement | null => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return null;
    const viewport = window.innerWidth;
    const width = Math.min(392, viewport - GUTTER * 2);
    const right = Math.max(GUTTER, Math.min(viewport - rect.right, viewport - width - GUTTER));
    const top = rect.bottom + 10;
    return { top, right, width, maxHeight: Math.max(260, window.innerHeight - top - GUTTER) };
  }, []);

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) buttonRef.current?.focus();
  }, []);

  const toggle = () => {
    if (open) {
      close();
      return;
    }
    const next = measure();
    if (!next) return;
    setPlacement(next);
    setOpen(true);
    void actions.refresh({ silent: true });
  };

  // Al navegar (un aviso, la pantalla completa u otra página) se cierra.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close(true);
    };
    const onResize = () => {
      const next = measure();
      if (next) setPlacement(next);
      else setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
    };
  }, [open, close, measure]);

  let body: ReactNode;
  if (state.loading && !hasItems) {
    body = (
      <div className="space-y-1.5 px-1" role="status" aria-label="Cargando notificaciones">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="h-14 animate-pulse rounded-[18px] bg-white/60" />
        ))}
      </div>
    );
  } else if (!hasItems && state.error) {
    body = <p className="mx-1 rounded-[16px] bg-rose-50 px-3.5 py-3 text-[12px] leading-5 text-rose-700">{state.error}</p>;
  } else if (!hasItems) {
    body = (
      <div className="flex flex-col items-center px-6 py-8 text-center">
        <span className="grid h-11 w-11 place-items-center rounded-full bg-accent-mist text-accent-strong">
          <Inbox className="h-5 w-5" strokeWidth={1.8} />
        </span>
        <p className="mt-3 text-[14px] font-semibold text-slate-900">Todo tranquilo</p>
        <p className="mt-1 text-[12px] leading-5 text-slate-500">Cuando haya avisos nuevos, aparecen aquí.</p>
      </div>
    );
  } else {
    body = (
      <>
        {state.error ? (
          <p className="mx-1 mb-2 rounded-[14px] bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-800">{state.error}</p>
        ) : null}
        {sections.unread.length > 0 ? (
          <QuickSection title="Sin leer" items={sections.unread} markingIds={state.markingIds} onMarkAsRead={actions.markAsRead} />
        ) : null}
        {sections.recent.length > 0 ? (
          <QuickSection
            title="Anteriores"
            items={sections.recent}
            markingIds={state.markingIds}
            onMarkAsRead={actions.markAsRead}
            offset={sections.unread.length}
          />
        ) : null}
        {moreUnread > 0 ? (
          <p className="px-2 pt-2.5 text-[11.5px] text-slate-500">
            {moreUnread === 1 ? "Hay 1 más sin leer" : `Hay ${moreUnread} más sin leer`} en la pantalla completa.
          </p>
        ) : null}
      </>
    );
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-label={unread > 0 ? `Notificaciones, ${unread} sin leer` : "Notificaciones"}
        title="Notificaciones"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className={cx(
          "zs-press relative grid place-items-center rounded-full border border-white/80 bg-white/80 text-slate-700 shadow-sm transition-colors hover:bg-white hover:text-slate-900",
          compact ? "h-10 w-10" : "h-11 w-11",
          (open || onFullPage) && "ring-2 ring-accent/60"
        )}
      >
        <Bell className="h-5 w-5" strokeWidth={1.8} />
        {unread > 0 ? (
          <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-[#e5484d] px-1 text-[11px] font-semibold leading-none text-white ring-2 ring-white">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </button>

      {open && placement && typeof document !== "undefined"
        ? createPortal(
            <>
              <div className="fixed inset-0 z-[60] max-sm:bg-slate-900/10" onClick={() => close()} aria-hidden="true" />
              <div
                ref={panelRef}
                id={panelId}
                role="dialog"
                aria-label="Notificaciones"
                tabIndex={-1}
                className="zs-glass-strong zs-menu-in fixed z-[61] flex flex-col overflow-hidden rounded-[24px] outline-none"
                style={{ top: placement.top, right: placement.right, width: placement.width, maxHeight: placement.maxHeight }}
                onClick={(event) => {
                  // Abrir un aviso o la pantalla completa cierra la vista rápida (aunque sea la misma página).
                  if ((event.target as HTMLElement).closest("a")) close();
                }}
              >
                <div className="flex items-center gap-2 px-4 pb-3 pt-4">
                  <h2 className="min-w-0 flex-1 font-display text-[16px] font-bold tracking-[-0.3px] text-slate-900">Notificaciones</h2>
                  {unread > 0 ? (
                    <span className="shrink-0 rounded-full bg-accent-mist px-2.5 py-1 text-[11px] font-semibold text-accent-strong">
                      {unread} sin leer
                    </span>
                  ) : null}
                </div>

                <div className="sidebar-scrollbar min-h-0 flex-1 overflow-y-auto px-2 pb-2">{body}</div>

                <div className="border-t border-slate-900/[0.06] p-3">
                  <Link href={FULL_HREF} className={btnClass("ghost", "sm", "w-full")}>
                    <Maximize2 className="h-4 w-4" strokeWidth={1.8} />
                    Acceder a pantalla completa
                  </Link>
                </div>
              </div>
            </>,
            document.body
          )
        : null}
    </>
  );
}
