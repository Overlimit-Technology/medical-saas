"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Zap } from "lucide-react";
import { Badge, Button, Card, ErrorState, SkeletonRows, cn, useToast } from "@/presentation/ui";
import { refreshShell } from "@/presentation/shell/useShell";
import type { RuleMeta } from "@/lib/tasks/catalog";
import { api } from "./shared";

type Rule = RuleMeta & { enabled: boolean; open: number };

/** Configuración > Reglas de tareas (solo Administrador): encender o apagar cada tarea automática. */
export default function ReglasTareas() {
  const toast = useToast();
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const json = await api<{ items: Rule[] }>("/api/tareas/reglas");
      setRules(json.items);
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (r: Rule) => {
    setBusy(r.key);
    try {
      const json = await api<{ items: Rule[] }>("/api/tareas/reglas", { method: "PUT", json: { ruleKey: r.key, enabled: !r.enabled } });
      setRules(json.items);
      refreshShell();
      toast({
        tone: "success",
        message: r.enabled ? `"${r.label}" apagada. Sus tareas abiertas se guardaron.` : `"${r.label}" encendida.`,
        action: { label: "Deshacer", onClick: async () => { const j = await api<{ items: Rule[] }>("/api/tareas/reglas", { method: "PUT", json: { ruleKey: r.key, enabled: r.enabled } }); setRules(j.items); refreshShell(); } },
      });
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo cambiar." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <nav>
        <Button size="sm" variant="ghost" icon={ArrowLeft} onClick={() => window.location.assign("/tareas")}>Tareas</Button>
      </nav>
      <header>
        <h1 className="font-display text-[40px] font-bold leading-[1.12] tracking-[-1.5px] text-ink max-sm:text-[30px] max-sm:tracking-[-1px]">Tareas automáticas</h1>
        <p className="mt-3 max-w-[640px] font-display text-[17px] font-medium leading-relaxed text-slate-600 max-sm:text-[15.5px]">Zensya crea estas tareas sola cuando algo queda pendiente, y las cierra cuando se resuelve. Enciende las que le sirvan a la sede.</p>
      </header>
      {status === "error" ? (
        <Card><ErrorState onRetry={() => void load()} /></Card>
      ) : status === "loading" || !rules ? (
        <Card><SkeletonRows rows={8} label="Cargando reglas" /></Card>
      ) : (
        <Card padded={false} className="overflow-hidden">
          <ul className="divide-y divide-line">
            {rules.map((r) => (
              <li key={r.key} className="flex items-start gap-4 px-5 py-4">
                <Zap className={cn("mt-1 h-4 w-4 shrink-0", r.enabled ? "text-accent-strong" : "text-ink-3")} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">{r.label}</p>
                  <p className="mt-0.5 text-sm text-ink-2">{r.description}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                    Para: {r.audience}
                    {r.open ? <Badge tone="accent">{r.open} abiertas</Badge> : null}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={r.enabled}
                  aria-label={`${r.enabled ? "Apagar" : "Encender"}: ${r.label}`}
                  disabled={busy === r.key}
                  onClick={() => void toggle(r)}
                  className={cn(
                    "relative mt-0.5 inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong disabled:opacity-60",
                    r.enabled ? "bg-accent-strong" : "bg-line",
                  )}
                >
                  <span className={cn("inline-block h-5 w-5 rounded-full bg-surface shadow transition-transform duration-base ease-spring", r.enabled ? "translate-x-6" : "translate-x-1")} />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
