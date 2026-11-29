"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { CampaignDto } from "@/server/campaigns/CampaignsService";

export default function CampaignEditor({ campaign }: { campaign?: CampaignDto }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const path = campaign ? `/api/campaigns/${encodeURIComponent(campaign.id)}` : "/api/campaigns";

  async function save(data: Record<string, unknown>) {
    if (busy) return false;
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch(path, {
        method: campaign ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const result = await res.json();
      if (!res.ok || !result.ok) {
        setNotice(result.error ?? "No se pudo guardar la campaña.");
        return false;
      }
      router.refresh();
      setNotice("Campaña guardada.");
      return true;
    } catch {
      setNotice("No se pudo guardar la campaña.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const budget = fields.get("budget");
    const success = await save({
      ...(campaign ? { action: "update" } : {}),
      name: fields.get("name"),
      goal: fields.get("goal"),
      startsOn: fields.get("startsOn") || null,
      endsOn: fields.get("endsOn") || null,
      budget: budget ? Number(budget) : null,
    });
    if (success && !campaign) form.reset();
  }

  return (
    <details className="rounded-2xl border border-current/10 p-4">
      <summary className="cursor-pointer font-medium">{campaign ? "Gestionar campaña" : "Nueva campaña"}</summary>
      <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={submit}>
        <label className="text-sm">Nombre
          <input className="block w-full rounded-lg border bg-transparent p-2" name="name" required maxLength={100} defaultValue={campaign?.name} />
        </label>
        <label className="text-sm">Objetivo
          <input className="block w-full rounded-lg border bg-transparent p-2" name="goal" maxLength={120} defaultValue={campaign?.goal} />
        </label>
        <label className="text-sm">Inicio
          <input className="block w-full rounded-lg border bg-transparent p-2" name="startsOn" type="date" defaultValue={campaign?.startsOn ?? ""} />
        </label>
        <label className="text-sm">Término
          <input className="block w-full rounded-lg border bg-transparent p-2" name="endsOn" type="date" defaultValue={campaign?.endsOn ?? ""} />
        </label>
        <label className="text-sm">Presupuesto en pesos
          <input className="block w-full rounded-lg border bg-transparent p-2" name="budget" type="number" min={0} max={1000000000} defaultValue={campaign?.budget ?? ""} />
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <button className="rounded-full border px-4 py-2 text-sm" disabled={busy}>{campaign ? "Guardar cambios" : "Crear campaña"}</button>
          {campaign && (
            <button type="button" className="rounded-full border px-4 py-2 text-sm" disabled={busy}
              onClick={() => void save({ action: campaign.archived ? "unarchive" : "archive" })}>
              {campaign.archived ? "Reactivar" : "Archivar"}
            </button>
          )}
        </div>
      </form>
      <p className="mt-2 text-sm" role="status">{notice}</p>
    </details>
  );
}
