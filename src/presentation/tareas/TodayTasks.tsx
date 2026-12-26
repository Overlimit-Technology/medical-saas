"use client";

import { useState } from "react";
import { ListChecks, Zap } from "lucide-react";
import { Button, Card, CardHeader, CompleteToggle, EmptyState, cn, useToast } from "@/presentation/ui";
import { refreshShell } from "@/presentation/shell/useShell";
import { dueGroup } from "@/lib/tasks/dates";
import { api, dueLabel, type Task } from "./shared";

/** "Tus tareas de hoy" para el Inicio de cada rol: vencidas y de hoy, completar sin salir, con "Deshacer". */
export default function TodayTasks({ data }: { data: { total: number; items: Task[] } }) {
  const toast = useToast();
  const [done, setDone] = useState<string[]>([]);
  const now = new Date();

  const complete = async (t: Task, next: boolean) => {
    setDone((d) => (next ? [...d, t.id] : d.filter((x) => x !== t.id)));
    try {
      await api(`/api/tareas/${t.id}`, { method: "PATCH", json: { status: next ? "DONE" : "OPEN" } });
      refreshShell();
      if (next) {
        toast({
          tone: "success",
          message: `Hecha: ${t.title}`,
          action: {
            label: "Deshacer",
            onClick: async () => {
              await api(`/api/tareas/${t.id}`, { method: "PATCH", json: { status: "OPEN" } });
              setDone((d) => d.filter((x) => x !== t.id));
              refreshShell();
            },
          },
        });
      }
    } catch (e) {
      setDone((d) => d.filter((x) => x !== t.id));
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo cambiar." });
    }
  };

  const pending = data.total - done.length;

  return (
    <Card padded={false} className="overflow-hidden animate-rise">
      <div className="flex items-start justify-between gap-3 px-5 pt-5">
        <CardHeader title="Tus tareas de hoy" description={pending > 0 ? pending === 1 ? "1 pendiente." : `${pending} pendientes, vencidas primero.` : undefined} />
        <Button size="sm" variant="ghost" onClick={() => window.location.assign("/tareas")}>Ver todas</Button>
      </div>
      {data.items.length === 0 ? (
        <EmptyState compact icon={ListChecks} title="Nada pendiente para hoy" />
      ) : (
        <ul className="mt-2 divide-y divide-line border-t border-line">
          {data.items.map((t) => {
            const isDone = done.includes(t.id);
            const overdue = !isDone && dueGroup(t.dueAt, t.dueHasTime, now) === "vencidas";
            return (
              <li key={t.id} className="flex items-center gap-1 pr-4">
                <CompleteToggle checked={isDone} onChange={(n) => void complete(t, n)} label={`Marcar como hecha: ${t.title}`} />
                <a href="/tareas" className="min-w-0 flex-1 py-2">
                  <span className={cn("block truncate text-sm font-medium", isDone ? "text-ink-3 line-through" : "text-ink")}>{t.title}</span>
                  <span className="flex items-center gap-1 text-xs text-ink-3">
                    {t.origin === "AUTOMATIC" ? <><Zap className="h-3 w-3 text-accent-strong" aria-hidden />Automática · </> : null}
                    {t.progress ? `${t.progress.done}/${t.progress.total} · ` : ""}
                    <span className={overdue ? "font-semibold text-danger" : ""}>{dueLabel(t, now)}</span>
                  </span>
                </a>
              </li>
            );
          })}
          {data.total > data.items.length ? (
            <li className="px-5 py-2.5 text-sm"><a href="/tareas" className="font-medium text-accent-strong hover:underline">y {data.total - data.items.length} más</a></li>
          ) : null}
        </ul>
      )}
    </Card>
  );
}
