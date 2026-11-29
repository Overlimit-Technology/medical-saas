"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Entry = { goal: number; received: number };

function monthLabel(month: string) {
  return new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T12:00:00Z`));
}

export default function ReviewGoal({ month, history, canEdit, saveAction, syncAction }: {
  month: string;
  history: Record<string, Entry>;
  canEdit: boolean;
  syncAction?: (month: string) => Promise<number>;
  saveAction: (month: string, goal: number, received: number) => Promise<void>;
}) {
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const router = useRouter();
  const value = history[month];
  const [received, setReceived] = useState(String(value?.received ?? 0));

  return (
    <section className="mx-auto max-w-3xl space-y-3 px-4 pb-6 sm:px-6">
      <h2 className="font-semibold">Meta de reseñas · {monthLabel(month)}</h2>
      <p className="text-sm">Registra cuántas reseñas nuevas muestra Google para este mes.</p>
      {value && (
        <div className="flex flex-wrap items-center gap-3">
          <progress aria-label="Avance de la meta de reseñas" value={Math.min(value.received, value.goal)} max={value.goal} />
          <span>{value.received} de {value.goal} reseñas</span>
        </div>
      )}
      {canEdit && (
        <form className="flex flex-wrap items-end gap-3 text-sm" onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setSaving(true);
          try {
            await saveAction(month, Number(data.get("goal")), Number(data.get("received")));
            setNotice("Meta y conteo guardados.");
            router.refresh();
          } catch {
            setNotice("No se pudo guardar. Recarga la página e inténtalo de nuevo.");
          } finally {
            setSaving(false);
          }
        }}>
          <label>Meta
            <input className="block w-24 rounded-lg border bg-transparent p-2" name="goal" type="number" min={1} max={10000} required defaultValue={value?.goal ?? ""} />
          </label>
          <label>Reseñas nuevas
            <input className="block w-32 rounded-lg border bg-transparent p-2" name="received" type="number" min={0} max={10000} required value={received} onChange={(event) => setReceived(event.target.value)} />
          </label>
          <button className="rounded-full border px-4 py-2" disabled={saving}>Guardar</button>
          {syncAction && (
            <button type="button" className="rounded-full border px-4 py-2" disabled={saving} onClick={async () => {
              setSaving(true);
              try {
                setReceived(String(await syncAction(month)));
                setNotice("Conteo leído de Google. Guarda para actualizar el historial.");
              } catch {
                setNotice("No pudimos consultar Google Business Profile.");
              } finally {
                setSaving(false);
              }
            }}>Consultar Google</button>
          )}
        </form>
      )}
      <p role="status" className="text-sm">{notice}</p>
      {Object.keys(history).some((key) => key < month) && (
        <details className="text-sm">
          <summary className="cursor-pointer">Meses anteriores</summary>
          <ul className="mt-2 space-y-1">
            {Object.entries(history).filter(([key]) => key < month).sort(([a], [b]) => b.localeCompare(a)).slice(0, 12).map(([key, item]) => (
              <li key={key}>{monthLabel(key)} · {item.received} de {item.goal}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
