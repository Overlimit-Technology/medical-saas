"use client";

import { useEffect, useState } from "react";
import { Notice, Loading } from "@/presentation/ui/zs";
import { cn, useToast } from "@/presentation/ui";
import type { RuleMeta } from "@/lib/tasks/catalog";
import { api } from "./shared";

type Rule = RuleMeta & { enabled: boolean; open: number; createdThisMonth: number };

export function RuleSwitch({ on, busy, label, onClick }: { on: boolean; busy?: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={busy}
      onClick={onClick}
      className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors duration-fast", on ? "bg-accent" : "bg-surface-2 ring-1 ring-line")}
    >
      <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] duration-fast", on ? "left-[22px]" : "left-0.5")} />
    </button>
  );
}

/** Las que trae Zensya: una frase, un ejemplo, cuántas creó en el mes y su interruptor. */
export default function ReadyRules() {
  const toast = useToast();
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    api<{ items: Rule[] }>("/api/tareas/reglas")
      .then((j) => setRules(j.items))
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudieron cargar."));
  }, []);

  const toggle = async (r: Rule) => {
    setBusy(r.key);
    try {
      const j = await api<{ items: Rule[] }>("/api/tareas/reglas", { method: "PUT", json: { ruleKey: r.key, enabled: !r.enabled } });
      setRules(j.items);
      toast({ tone: "success", message: r.enabled ? "Apagada: sus tareas abiertas se quitaron." : "Encendida: revisa lo pendiente desde ahora." });
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo cambiar." });
    } finally {
      setBusy(null);
    }
  };

  if (error) return <Notice tone="err">{error}</Notice>;
  if (!rules) return <Loading />;
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
      {rules.map((r) => (
        <li key={r.key} className="flex items-start gap-4 px-4 py-3.5">
          <div className={cn("min-w-0 flex-1", !r.enabled && "opacity-60")}>
            <p className="text-[15px] font-medium text-ink">{r.sentence}</p>
            <p className="mt-0.5 text-sm text-ink-2">Ejemplo: «{r.example}»</p>
            <p className="mt-0.5 text-xs text-ink-3">
              La ve: {r.audience.toLowerCase()} · {r.createdThisMonth === 1 ? "creó 1 tarea" : `creó ${r.createdThisMonth} tareas`} este mes
              {r.open ? ` · ${r.open} por hacer` : ""}
            </p>
          </div>
          <RuleSwitch on={r.enabled} busy={busy === r.key} label={`${r.enabled ? "Apagar" : "Encender"}: ${r.sentence}`} onClick={() => void toggle(r)} />
        </li>
      ))}
    </ul>
  );
}
