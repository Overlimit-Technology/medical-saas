"use client";

import type { LucideIcon } from "lucide-react";

export function formatDate(value: string, options?: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("es-CL", options ?? { day: "2-digit", month: "short", year: "numeric" }).format(
    new Date(value)
  );
}

export function formatNumber(value: number) {
  return new Intl.NumberFormat("es-CL").format(value);
}

export function getInitials(seed: string) {
  const parts = seed.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "ZA";
  return parts
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

export function displayUserName(user: { firstName: string; lastName: string; email: string }) {
  return [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || user.email;
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div>
        {eyebrow && (
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-3">{eyebrow}</p>
        )}
        <h1 className="mt-1 text-3xl font-semibold tracking-normal text-ink">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-sm text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatTile({
  label,
  value,
  sub,
  icon: Icon,
  tone = "teal",
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon: LucideIcon;
  tone?: "teal" | "cyan" | "emerald" | "amber" | "violet" | "rose" | "slate";
}) {
  const toneClass = {
    teal: "bg-accent-soft text-accent-strong ring-teal-100",
    cyan: "bg-accent-soft text-accent-strong ring-cyan-100",
    emerald: "bg-success-soft text-success ring-emerald-100",
    amber: "bg-warning-soft text-warning ring-amber-100",
    violet: "bg-accent-soft text-accent-strong ring-violet-100",
    rose: "bg-danger-soft text-danger ring-rose-100",
    slate: "bg-surface-2 text-ink ring-line",
  }[tone];

  return (
    <div className="rounded-xl border border-line bg-surface p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-2">{label}</p>
          <p className="mt-2 text-3xl font-bold leading-none text-ink">{value}</p>
          {sub && <p className="mt-2 text-sm text-ink-2">{sub}</p>}
        </div>
        <div className={`rounded-lg p-2.5 ring-1 ${toneClass}`}>
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </div>
  );
}

export function Badge({
  children,
  tone = "slate",
}: {
  children: React.ReactNode;
  tone?: "teal" | "cyan" | "emerald" | "amber" | "violet" | "rose" | "slate";
}) {
  const toneClass = {
    teal: "bg-accent-soft text-accent-strong ring-teal-200",
    cyan: "bg-accent-soft text-accent-strong ring-cyan-200",
    emerald: "bg-success-soft text-success ring-emerald-200",
    amber: "bg-warning-soft text-warning ring-amber-200",
    violet: "bg-accent-soft text-accent-strong ring-violet-200",
    rose: "bg-danger-soft text-danger ring-rose-200",
    slate: "bg-surface-2 text-ink ring-line",
  }[tone];

  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${toneClass}`}>
      {children}
    </span>
  );
}

export function ProgressBar({
  value,
  tone = "teal",
}: {
  value: number;
  tone?: "teal" | "cyan" | "emerald" | "amber" | "violet" | "rose" | "slate";
}) {
  const barClass = {
    teal: "bg-accent",
    cyan: "bg-accent",
    emerald: "bg-success",
    amber: "bg-amber-500",
    violet: "bg-accent",
    rose: "bg-danger",
    slate: "bg-ink-3",
  }[tone];
  const safeValue = Math.max(0, Math.min(100, value));

  return (
    <div className="h-2 overflow-hidden rounded-full bg-surface-2">
      <div className={`h-full rounded-full ${barClass}`} style={{ width: `${safeValue}%` }} />
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line bg-surface px-6 py-10 text-center">
      <p className="text-sm font-semibold text-ink">{title}</p>
      {children && <div className="mt-1 text-sm text-ink-2">{children}</div>}
    </div>
  );
}
