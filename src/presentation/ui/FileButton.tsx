"use client";

import { Loader2, Paperclip, X } from "lucide-react";
import { cn } from "./cn";

/**
 * Elegir un archivo con un botón de la app: el del navegador sale sin diseño y a veces en otro idioma.
 * Con `fileName` muestra lo elegido y, si hay `onClear`, deja quitarlo.
 */
export function FileButton({
  label,
  accept,
  busy = false,
  onFile,
  fileName,
  onClear,
  variant = "button",
  id,
  "aria-describedby": describedBy,
}: {
  label: string;
  accept: string;
  busy?: boolean;
  onFile: (f: File) => void;
  fileName?: string | null;
  onClear?: () => void;
  variant?: "button" | "link";
  /** Los pone `Field`. */
  id?: string;
  "aria-describedby"?: string;
}) {
  const Icon = busy ? Loader2 : Paperclip;
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1">
      <label
        className={cn(
          "inline-flex min-w-0 cursor-pointer items-center gap-2",
          variant === "link"
            ? "min-h-9 text-[14.5px] font-semibold text-accent-strong focus-within:underline hover:underline"
            : "min-h-[44px] rounded-full border border-field bg-surface px-4 text-sm font-medium text-ink transition-colors focus-within:ring-2 focus-within:ring-accent/60 hover:bg-surface-2",
          busy && "pointer-events-none opacity-70",
        )}
      >
        <Icon className={cn("h-4 w-4 shrink-0", busy && "animate-spin")} aria-hidden />
        <span className="truncate">{busy ? "Subiendo…" : fileName ?? label}</span>
        <input
          id={id}
          aria-describedby={describedBy}
          type="file"
          accept={accept}
          disabled={busy}
          aria-label={fileName ? `${label}: ${fileName}` : label}
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) onFile(f);
          }}
        />
      </label>
      {fileName && onClear && !busy ? (
        <button type="button" onClick={onClear} aria-label="Quitar archivo" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-surface-2 hover:text-ink">
          <X className="h-4 w-4" aria-hidden />
        </button>
      ) : null}
    </span>
  );
}
