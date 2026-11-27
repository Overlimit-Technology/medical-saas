"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import NotificationsQuickView from "@/presentation/notifications/NotificationsQuickView";
import type { useShell } from "@/presentation/shell/useShell";

const ACCOUNT_HREF = "/mi-cuenta";

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");

/**
 * Accesos directos de la esquina superior derecha: la campana de Notificaciones (con contador de no
 * leídas y su vista rápida) y Cuenta.
 */
export default function HeaderShortcuts({ shell, compact = false }: { shell: ReturnType<typeof useShell>; compact?: boolean }) {
  const pathname = usePathname() ?? "";

  const p = shell.profile;
  const displayName = p ? `${p.firstName} ${p.lastName}`.trim() || p.email : "Mi cuenta";
  const initials = p ? `${p.firstName?.[0] ?? ""}${p.lastName?.[0] ?? ""}`.toUpperCase() || "?" : "";
  const onAccount = pathname === ACCOUNT_HREF || pathname.startsWith(`${ACCOUNT_HREF}/`);

  return (
    <div className="flex shrink-0 items-center gap-2">
      <NotificationsQuickView compact={compact} />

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
            <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-accent to-accent-2 font-display text-[12px] font-bold text-slate-900">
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
