"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bug, CheckCircle2, ChevronDown, RotateCcw } from "lucide-react";
import { Badge, formatDate } from "./SuperAdminPrimitives";
import type { ErrorEventView } from "@/server/monitoring/errorMonitor";

const SOURCE: Record<string, string> = { api: "Servidor", client: "Pantalla", cron: "Proceso automático", server: "Servidor" };

/** P1 #9 · Errores inesperados de los últimos 14 días, agrupados. Sin datos de pacientes (se limpian al guardar). */
export default function ErrorEventsCard({ events }: { events: ErrorEventView[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const pending = events.filter((e) => !e.resolvedAt);

  const toggle = async (id: string, resolved: boolean) => {
    setBusy(id);
    await fetch(`/api/super-admin/errors/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resolved }) }).catch(() => null);
    setBusy(null);
    router.refresh();
  };

  return (
    <section className="rounded-xl border border-line bg-surface p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Bug className="mt-0.5 h-5 w-5 text-[#0e88ab]" aria-hidden />
          <div>
            <h2 className="text-base font-semibold text-ink">Errores</h2>
            <p className="mt-1 max-w-[70ch] text-sm text-ink-2">
              Fallas inesperadas del servidor, de las pantallas y de los procesos automáticos en los últimos 14 días, agrupadas. Se guardan sin RUT,
              correos, teléfonos, ids ni textos entre comillas. Con <code className="text-xs">ERROR_ALERT_EMAIL</code> llega un correo cuando aparece uno nuevo.
            </p>
          </div>
        </div>
        <Badge tone={pending.length ? "amber" : "emerald"}>{pending.length ? `${pending.length} sin resolver` : "Sin errores pendientes"}</Badge>
      </div>
      {events.length ? (
        <ul className="mt-4 divide-y divide-line rounded-lg border border-line">
          {events.map((e) => (
            <li key={e.id} className={e.resolvedAt ? "opacity-60" : undefined}>
              <div className="flex flex-wrap items-start justify-between gap-3 px-3 py-2.5">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-start gap-2 text-left"
                  aria-expanded={open === e.id}
                  onClick={() => setOpen(open === e.id ? null : e.id)}
                >
                  <ChevronDown className={`mt-0.5 h-4 w-4 shrink-0 text-ink-3 transition ${open === e.id ? "rotate-180" : ""}`} aria-hidden />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-ink">
                      {e.name}: {e.message}
                    </span>
                    <span className="block text-xs text-ink-3">
                      {SOURCE[e.source] ?? e.source}
                      {e.route ? ` · ${e.route}` : ""}
                      {e.status ? ` · ${e.status}` : ""} · {e.count} {e.count === 1 ? "vez" : "veces"} · última {formatDate(e.lastSeenAt, { dateStyle: "short", timeStyle: "short", hourCycle: "h23" })}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  disabled={busy === e.id}
                  onClick={() => void toggle(e.id, !e.resolvedAt)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-xs font-medium text-ink-2 hover:bg-surface-2 disabled:opacity-50"
                >
                  {e.resolvedAt ? <RotateCcw className="h-3.5 w-3.5" aria-hidden /> : <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />}
                  {e.resolvedAt ? "Reabrir" : "Marcar resuelto"}
                </button>
              </div>
              {open === e.id ? (
                <div className="border-t border-line bg-surface-2 px-3 py-2 text-xs text-ink-2">
                  <p>Primera vez: {formatDate(e.firstSeenAt, { dateStyle: "medium", timeStyle: "short", hourCycle: "h23" })}</p>
                  {e.stack ? <pre className="mt-2 overflow-x-auto whitespace-pre text-[11px] leading-relaxed">{e.stack}</pre> : <p className="mt-1">Sin stack.</p>}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-ink-3">No hubo errores inesperados en los últimos 14 días.</p>
      )}
    </section>
  );
}
