"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Bell } from "lucide-react";
import type { useShell } from "@/presentation/shell/useShell";

const NOTIFICATIONS_HREF = "/notificaciones";
const ACCOUNT_HREF = "/mi-cuenta";

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");

/**
 * Accesos directos de la esquina superior derecha: Notificaciones (con contador de no leídas) y Cuenta.
 * Antes Notificaciones vivía en el menú lateral; ahora está siempre a mano en el header.
 */
// Una sola consulta compartida entre las dos copias del header (celular y escritorio), reutilizada 30 s.
const UNREAD_TTL_MS = 30_000;
let unreadCache: { at: number; value: Promise<number> } | null = null;
function fetchUnread(force = false): Promise<number> {
  // Aunque se fuerce, dos pedidos casi simultáneos (las dos copias del header) comparten la misma respuesta.
  const ttl = force ? 5_000 : UNREAD_TTL_MS;
  if (unreadCache && Date.now() - unreadCache.at < ttl) return unreadCache.value;
  const value = fetch("/api/internal-alerts")
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => Number(data?.unreadCount) || 0)
    .catch(() => 0);
  unreadCache = { at: Date.now(), value };
  return value;
}

export default function HeaderShortcuts({ shell, compact = false }: { shell: ReturnType<typeof useShell>; compact?: boolean }) {
  const pathname = usePathname() ?? "";
  const [unread, setUnread] = useState(0);

  // Avisos sin leer: al cambiar de página (usando la caché) y cada minuto si la pestaña está visible.
  useEffect(() => {
    let alive = true;
    const load = (force = false) => void fetchUnread(force).then((n) => alive && setUnread(n));
    load(pathname === NOTIFICATIONS_HREF);
    const timer = window.setInterval(() => {
      if (!document.hidden) load(true);
    }, 60_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [pathname]);

  const p = shell.profile;
  const displayName = p ? `${p.firstName} ${p.lastName}`.trim() || p.email : "Mi cuenta";
  const initials = p ? `${p.firstName?.[0] ?? ""}${p.lastName?.[0] ?? ""}`.toUpperCase() || "?" : "";
  const onNotifications = pathname === NOTIFICATIONS_HREF || pathname.startsWith(`${NOTIFICATIONS_HREF}/`);
  const onAccount = pathname === ACCOUNT_HREF || pathname.startsWith(`${ACCOUNT_HREF}/`);
  const size = compact ? "h-10 w-10" : "h-11 w-11";

  return (
    <div className="flex shrink-0 items-center gap-2">
      <Link
        href={NOTIFICATIONS_HREF}
        aria-label={unread > 0 ? `Notificaciones, ${unread} sin leer` : "Notificaciones"}
        title="Notificaciones"
        aria-current={onNotifications ? "page" : undefined}
        className={cx(
          "zs-press relative grid place-items-center rounded-full border border-white/80 bg-white/80 text-slate-700 shadow-sm transition-colors hover:bg-white hover:text-slate-900",
          size,
          onNotifications && "ring-2 ring-accent/60"
        )}
      >
        <Bell className="h-5 w-5" strokeWidth={1.8} />
        {unread > 0 ? (
          <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-[#e5484d] px-1 text-[11px] font-semibold leading-none text-white ring-2 ring-white">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </Link>

      <Link
        href={ACCOUNT_HREF}
        aria-label="Mi cuenta"
        title="Mi cuenta"
        aria-current={onAccount ? "page" : undefined}
        className={cx(
          "zs-press flex items-center gap-2.5 rounded-full border border-white/80 bg-white/80 text-slate-700 shadow-sm transition-colors hover:bg-white",
          compact ? "p-1" : "py-1 pl-1 pr-4",
          onAccount && "ring-2 ring-accent/60"
        )}
      >
        <span className={cx("block shrink-0 overflow-hidden rounded-full", compact ? "h-8 w-8" : "h-9 w-9")}>
          {p?.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.image} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-accent to-[#84d9e1] font-display text-[12px] font-bold text-slate-900">
              {initials}
            </span>
          )}
        </span>
        {!compact ? (
          <span className="hidden min-w-0 max-w-[180px] xl:block">
            <span className="block truncate text-[13.5px] font-semibold text-slate-900">{displayName}</span>
            <span className="block truncate text-[11.5px] text-slate-500">Cuenta</span>
          </span>
        ) : null}
      </Link>
    </div>
  );
}
