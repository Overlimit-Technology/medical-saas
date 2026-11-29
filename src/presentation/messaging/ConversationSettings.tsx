"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function ConversationSettings({ minutes, saveAction }: { minutes: number; saveAction: (value: number) => Promise<void> }) {
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const router = useRouter();

  return (
    <details className="px-3 pb-2 text-sm">
      <summary className="cursor-pointer">Plazo de respuesta</summary>
      <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setSaving(true);
        try {
          await saveAction(Number(data.get("minutes")));
          router.refresh();
          setNotice("Plazo guardado.");
        } catch {
          setNotice("No se pudo guardar el plazo.");
        } finally {
          setSaving(false);
        }
      }}>
        <label className="flex items-center gap-2">Minutos
          <input name="minutes" type="number" className="w-24 rounded-lg border bg-transparent p-1"
            min={5} max={1440} required defaultValue={minutes} />
        </label>
        <button className="rounded-full border px-3 py-1" disabled={saving}>Guardar</button>
        <span role="status">{notice}</span>
      </form>
    </details>
  );
}
