"use client";

import type { LucideIcon } from "lucide-react";
import { CloudOff, Inbox, RotateCw } from "lucide-react";
import { Button } from "./Button";
import { cn } from "./cn";

/**
 * Regla del rediseño: vacío, cargando y error SIEMPRE se ven distintos.
 * Un error nunca se muestra como "no hay datos" (ver auditoria-ux.md, C-03).
 */

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  compact,
  className,
}: {
  icon?: LucideIcon;
  /** Qué pasa: "Todavía no hay pacientes en esta sede". */
  title: string;
  /** Qué hacer: "Agrega el primero o impórtalos desde una planilla". */
  description?: string;
  /** El botón que resuelve el vacío. */
  action?: React.ReactNode;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center text-center animate-rise", compact ? "gap-2 px-4 py-8" : "gap-3 px-6 py-14", className)}>
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-strong">
        <Icon className="h-6 w-6" aria-hidden />
      </span>
      <p className="font-display text-base font-bold text-ink">{title}</p>
      {description ? <p className="max-w-sm text-sm text-ink-2">{description}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

/** Cuando falla Zensya y no la conexión de la persona. */
export const SERVER_ERROR_TEXT = "El problema es nuestro, no de tu internet. Tus datos están bien. Prueba de nuevo y, si sigue, escríbenos.";

export function ErrorState({
  title = "No pudimos cargar esta información",
  description = "Puede ser la conexión a internet. Tus datos no se han perdido. Prueba de nuevo en unos segundos.",
  onRetry,
  compact,
  className,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div role="alert" className={cn("flex flex-col items-center justify-center text-center animate-rise", compact ? "gap-2 px-4 py-8" : "gap-3 px-6 py-14", className)}>
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-warning-soft text-warning">
        <CloudOff className="h-6 w-6" aria-hidden />
      </span>
      <p className="font-display text-base font-bold text-ink">{title}</p>
      <p className="max-w-sm text-sm text-ink-2">{description}</p>
      {onRetry ? (
        <Button variant="secondary" icon={RotateCw} onClick={onRetry} className="mt-2">
          Reintentar
        </Button>
      ) : null}
    </div>
  );
}

/** Bloque de carga con brillo. Dale la forma de lo que va a aparecer. */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("zs-skeleton rounded-md", className)} aria-hidden />;
}

/** Filas de carga para listas y tablas. Anuncia "Cargando" a lectores de pantalla. */
export function SkeletonRows({ rows = 5, label = "Cargando" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="divide-y divide-line">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3.5">
          <Skeleton className="h-9 w-9 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
          </div>
          <Skeleton className="h-6 w-20 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export type AsyncStatus = "loading" | "error" | "empty" | "ready";

/** Elige qué mostrar según el estado. Evita olvidar uno de los tres. */
export function AsyncContent({
  status,
  loading,
  empty,
  onRetry,
  children,
}: {
  status: AsyncStatus;
  loading?: React.ReactNode;
  empty: React.ReactNode;
  onRetry?: () => void;
  children: React.ReactNode;
}) {
  if (status === "loading") return <>{loading ?? <SkeletonRows />}</>;
  if (status === "error") return <ErrorState onRetry={onRetry} compact />;
  if (status === "empty") return <>{empty}</>;
  return <>{children}</>;
}
