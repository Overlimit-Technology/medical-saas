"use client";

/**
 * Cifra sobria: etiqueta, número que rueda como odómetro y una pista corta. Sin íconos ni brillos.
 * Con `href` u `onClick` es un acceso: solo marca el borde al pasar el cursor.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "./cn";
import { Odometer } from "./Odometer";

export type MetricTone = "default" | "warn" | "danger";

export function MetricTile({
  label,
  value,
  hint,
  tone = "default",
  href,
  onClick,
  className,
}: {
  label: string;
  value: string | number;
  hint?: ReactNode;
  /** Colorea solo la pista: para lo vencido o pendiente. */
  tone?: MetricTone;
  href?: string;
  onClick?: () => void;
  className?: string;
}) {
  const body = (
    <>
      <span className="block text-[12px] font-medium text-slate-500">{label}</span>
      <b className="mt-1.5 block font-display text-[26px] font-bold leading-none tracking-[-0.6px] text-slate-900">
        <Odometer value={value} />
      </b>
      {hint ? (
        <span className={cn("mt-2 block truncate text-[12px]", tone === "danger" ? "text-[#be123c]" : tone === "warn" ? "text-[#a14806]" : "text-slate-500")}>{hint}</span>
      ) : null}
    </>
  );
  const base = cn(
    "block min-w-0 rounded-2xl border border-slate-200/70 bg-white px-4 py-3.5 text-left outline-none transition-[border-color,box-shadow] duration-200 focus-visible:ring-2 focus-visible:ring-accent/60",
    (href || onClick) && "hover:border-slate-300 hover:shadow-[0_8px_20px_-16px_rgba(13,27,42,.35)]",
    className
  );
  if (href) {
    return (
      <Link href={href} className={base}>
        {body}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={base}>
        {body}
      </button>
    );
  }
  return <div className={base}>{body}</div>;
}
