"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { api } from "../dashboard/format";
import { btnGhost } from "../dashboard/ui";

/** Tarjeta de seccion de las pantallas de gestion (mismo estilo que el Dashboard del super admin). */
export function Panel({
  title,
  description,
  actions,
  children,
  className = "",
  headingLevel = 2,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  headingLevel?: 2 | 3;
}) {
  const H = headingLevel === 2 ? "h2" : "h3";
  return (
    <section className={`rounded-xl border border-line bg-surface p-5 shadow-sm ${className}`}>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <H className="text-base font-semibold text-ink">{title}</H>
          {description && <p className="mt-0.5 text-sm text-ink-2">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

/** Lista de definicion en dos columnas (Suscripcion, Uso de la plataforma, Cuota y costo). */
export function InfoList({ items }: { items: { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className="divide-y divide-line text-sm">
      {items.map((it) => (
        <div key={it.label} className="flex items-baseline justify-between gap-4 py-2">
          <dt className="text-ink-2">{it.label}</dt>
          <dd className="text-right font-medium text-ink">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function LoadingRows({ rows = 4, label = "Cargando" }: { rows?: number; label?: string }) {
  return (
    <div className="space-y-2" role="status" aria-label={label}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-10 animate-pulse rounded-lg bg-surface-2" />
      ))}
      <span className="sr-only">{label}...</span>
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-danger/20 bg-danger-soft/40 p-6 text-center" role="alert">
      <AlertTriangle className="h-6 w-6 text-danger" aria-hidden="true" />
      <p className="text-sm text-ink">{message}</p>
      {onRetry && (
        <button type="button" className={btnGhost} onClick={onRetry}>
          <RefreshCw className="h-4 w-4" />
          Reintentar
        </button>
      )}
    </div>
  );
}

/** Carga JSON de una ruta del super admin con estados de carga y error, y `reload()` para refrescar. */
export function useApiData<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const [key, setKey] = useState(0);
  const reqId = useRef(0);

  useEffect(() => {
    if (!path) return;
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    api<T>(path)
      .then((res) => id === reqId.current && setData(res))
      .catch((err) => id === reqId.current && setError(err instanceof Error ? err.message : "No se pudo cargar la información."))
      .finally(() => id === reqId.current && setLoading(false));
  }, [path, key]);

  const reload = useCallback(() => setKey((k) => k + 1), []);
  return { data, error, loading, reload, setData };
}

export const tableHead = "bg-surface-2 text-xs uppercase tracking-wide text-ink-2";
export const th = "px-4 py-3 font-semibold";
export const td = "px-4 py-3";

/** Campo de texto para formularios sobre tarjetas blancas (el inputClass de los modales usa borde blanco). */
export const pageInputClass =
  "w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-slate-900 shadow-[inset_0_1px_2px_rgba(13,27,42,.06)] outline-none transition duration-200 focus:border-[#0e88ab] focus:ring-[3px] focus:ring-[#50c9d5]/25 disabled:bg-surface-2";
