import { LinkIfAllowed } from "@/presentation/shell/LinkIfAllowed";
import { formatBytes, type StorageUsage } from "@/lib/storage/storageLimits";

/** PS04 · Barra del espacio de la sede. `compact`: una línea, para Ficha › Documentos. */
export function StorageUsageBar({ usage, compact = false }: { usage: StorageUsage; compact?: boolean }) {
  const tone = usage.level >= 95 ? "bg-[var(--err-text)]" : usage.level >= 80 ? "bg-[var(--warn-text)]" : "bg-accent";
  const pct = Math.max(usage.percent, usage.usedBytes > 0 ? 1 : 0);
  const bar = (
    <div
      className="h-1.5 overflow-hidden rounded-full bg-surface-2"
      role="progressbar"
      aria-valuenow={Math.round(usage.percent)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label="Espacio usado por la sede"
    >
      <div className={`h-full rounded-full ${tone} transition-[width] duration-slow ease-spring`} style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
  );
  const text = `${formatBytes(usage.usedBytes)} de ${formatBytes(usage.limitBytes)}`;

  if (compact) {
    return (
      <div className="flex items-center gap-3 text-xs text-ink-3">
        <span className="shrink-0">Espacio de la sede</span>
        <div className="min-w-[80px] flex-1">{bar}</div>
        <span className="shrink-0 tabular-nums">{text}</span>
        {usage.level >= 80 ? (
          <LinkIfAllowed href="/configuracion/plan" className="shrink-0 font-semibold text-accent-strong hover:underline" otherwise={<b className="shrink-0">{usage.level === 100 ? "Lleno" : "Casi lleno"}</b>}>
            {usage.level === 100 ? "Lleno · ver plan" : "Ver plan"}
          </LinkIfAllowed>
        ) : null}
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-ink-2">Espacio usado</span>
        <span className="font-display font-bold tabular-nums text-ink">
          {formatBytes(usage.usedBytes)}
          <span className="font-sans text-xs font-normal text-ink-3"> de {formatBytes(usage.limitBytes)} · {usage.percent} %</span>
        </span>
      </div>
      <div className="mt-2">{bar}</div>
      {usage.level === 100 ? (
        <p className="mt-2 text-sm font-semibold text-[var(--err-text)]">El espacio está lleno: las subidas nuevas están bloqueadas hasta liberar espacio o ampliar el plan.</p>
      ) : usage.level >= 80 ? (
        <p className="mt-2 text-sm text-[var(--warn-text)]">Queda poco espacio. Escríbenos para ampliar el plan antes de que se llene.</p>
      ) : null}
      <ul className="mt-4 grid gap-2 sm:grid-cols-2">
        {usage.byCategory
          .filter((c) => c.count > 0 || c.category !== "OTHER")
          .map((c) => (
            <li key={c.category} className="flex items-center justify-between rounded-xl bg-surface-2 px-3 py-2 text-sm">
              <span className="text-ink-2">{c.label}</span>
              <span className="tabular-nums text-ink">
                {formatBytes(c.bytes)} <span className="text-xs text-ink-3">· {c.count} {c.count === 1 ? "archivo" : "archivos"}</span>
              </span>
            </li>
          ))}
      </ul>
    </div>
  );
}
