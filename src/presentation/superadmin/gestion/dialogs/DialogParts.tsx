"use client";

import type { LucideIcon } from "lucide-react";
import { btnDanger, btnGhost, btnPrimary } from "../../dashboard/ui";

export type ClinicRef = { id: string; name: string };

/** Icono + texto explicativo al inicio de cada dialogo de accion (artboard Acciones). */
export function DialogIntro({
  icon: Icon,
  tone = "accent",
  children,
}: {
  icon: LucideIcon;
  tone?: "accent" | "danger" | "warning";
  children: React.ReactNode;
}) {
  const toneClass = {
    accent: "bg-accent-soft text-accent-strong",
    danger: "bg-danger-soft text-danger",
    warning: "bg-warning-soft text-warning",
  }[tone];
  return (
    <div className="flex items-start gap-3">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${toneClass}`} aria-hidden="true">
        <Icon className="h-4 w-4" />
      </span>
      <div className="text-sm text-slate-600">{children}</div>
    </div>
  );
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
      {error}
    </p>
  );
}

export function DialogActions({
  busy,
  onCancel,
  confirmLabel,
  busyLabel = "Guardando...",
  danger,
  disabled,
}: {
  busy: boolean;
  onCancel: () => void;
  confirmLabel: string;
  busyLabel?: string;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <button type="button" className={btnGhost} onClick={onCancel} disabled={busy}>
        Cancelar
      </button>
      <button type="submit" className={danger ? btnDanger : btnPrimary} disabled={busy || disabled}>
        {busy ? busyLabel : confirmLabel}
      </button>
    </div>
  );
}

/** Opcion de radio con estilo de tarjeta (motivos, reglas). */
export function RadioCard({
  name,
  value,
  checked,
  onChange,
  label,
  hint,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: (value: string) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 text-sm transition focus-within:ring-2 focus-within:ring-accent/40 ${
        checked ? "border-accent-strong bg-accent-soft" : "border-line bg-white/70 hover:bg-white"
      }`}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={() => onChange(value)}
        className="mt-0.5 h-4 w-4 accent-[#0e88ab]"
      />
      <span>
        <span className="block font-medium text-ink">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-ink-2">{hint}</span>}
      </span>
    </label>
  );
}

export function CheckRow({
  checked,
  onChange,
  children,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className={`flex items-start gap-2.5 text-sm text-ink ${disabled ? "opacity-60" : "cursor-pointer"}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 accent-[#0e88ab]"
      />
      <span>{children}</span>
    </label>
  );
}
