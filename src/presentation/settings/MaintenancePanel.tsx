"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Field, Input, Select, Textarea } from "@/presentation/ui";
import { Notice } from "@/presentation/ui/zs";
import { SidePanel } from "@/presentation/ui/SidePanel";
import { useToast } from "@/presentation/common/dialogs";
import { MAINTENANCE_KINDS, maintenanceKindLabel } from "@/lib/resources/maintenance";
import { chileDateString } from "@/lib/chileTime";

/** F-029 · Ficha del equipo: datos, cada cuántos días se mantiene, próxima fecha e historial de mantenciones. */

type Detail = {
  resource: { id: string; name: string; kind: string; brand: string | null; model: string | null; serialNumber: string | null; maintenanceEveryDays: number | null };
  nextDue: string | null;
  state: "ok" | "soon" | "overdue" | null;
  history: Array<{ id: string; performedAt: string; kind: string; provider: string | null; cost: number | null; notes: string | null }>;
};

const day = (iso: string) => new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
const dayOf = (iso: string) => new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Santiago" }).format(new Date(iso));
const clp = (n: number) => new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 }).format(n);

async function send(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.ok) throw new Error(j?.error ?? "No se pudo guardar.");
  return j;
}

export function MaintenancePanel({ resourceId, canEdit, onClose, onChanged }: { resourceId: string | null; canEdit: boolean; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState({ brand: "", model: "", serialNumber: "", every: "" });
  const [rec, setRec] = useState({ date: chileDateString(new Date()), kind: "PREVENTIVA", provider: "", cost: "", notes: "" });
  const [busy, setBusy] = useState<"info" | "rec" | null>(null);

  const load = useCallback(async () => {
    if (!resourceId) return;
    const res = await fetch(`/api/resources/${resourceId}/mantenciones`, { cache: "no-store" }).catch(() => null);
    const j = await res?.json().catch(() => null);
    if (!res?.ok || !j?.ok) return setError(j?.error ?? "No se pudo cargar la ficha.");
    setError(null);
    setData(j);
    setInfo({
      brand: j.resource.brand ?? "",
      model: j.resource.model ?? "",
      serialNumber: j.resource.serialNumber ?? "",
      every: j.resource.maintenanceEveryDays ? String(j.resource.maintenanceEveryDays) : "",
    });
  }, [resourceId]);

  useEffect(() => {
    setData(null);
    setRec({ date: chileDateString(new Date()), kind: "PREVENTIVA", provider: "", cost: "", notes: "" });
    void load();
  }, [load]);

  if (!resourceId) return null;

  const saveInfo = async () => {
    const every = info.every.trim();
    if (every && (!/^\d+$/.test(every) || Number(every) < 1 || Number(every) > 1825)) return toast({ tone: "error", message: "La mantención va cada 1 a 1825 días, o déjalo vacío." });
    setBusy("info");
    try {
      await send(`/api/resources/${resourceId}`, "PATCH", {
        brand: info.brand || null,
        model: info.model || null,
        serialNumber: info.serialNumber || null,
        maintenanceEveryDays: every ? Number(every) : null,
      });
      toast({ tone: "success", message: "Ficha guardada." });
      await load();
      onChanged();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo guardar." });
    } finally {
      setBusy(null);
    }
  };

  const record = async () => {
    const cost = rec.cost.replace(/\D/g, "");
    setBusy("rec");
    try {
      await send(`/api/resources/${resourceId}/mantenciones`, "POST", {
        date: rec.date,
        kind: rec.kind,
        provider: rec.provider || null,
        cost: cost ? Number(cost) : null,
        notes: rec.notes || null,
      });
      toast({ tone: "success", message: "Mantención registrada." });
      setRec({ date: chileDateString(new Date()), kind: "PREVENTIVA", provider: "", cost: "", notes: "" });
      await load();
      onChanged();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo registrar." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <SidePanel open onClose={onClose} title={data ? `Ficha de ${data.resource.name}` : "Ficha del equipo"} description="Datos del equipo y sus mantenciones." width={560}>
      {error ? <Notice tone="err">{error}</Notice> : null}
      {!data && !error ? <p className="text-sm text-ink-2">Cargando…</p> : null}
      {data ? (
        <div className="flex flex-col gap-5">
          <section className="flex flex-wrap items-center gap-2 text-sm text-ink">
            {data.nextDue ? (
              <>
                Próxima mantención: <strong>{day(data.nextDue)}</strong>
                {data.state === "overdue" ? <Badge tone="danger">Atrasada</Badge> : data.state === "soon" ? <Badge tone="warning">Esta semana</Badge> : <Badge tone="success">Al día</Badge>}
              </>
            ) : (
              <span className="text-ink-2">Sin mantención programada. Indica cada cuántos días se hace y Tareas avisará una semana antes.</span>
            )}
          </section>

          <section className="grid gap-3 sm:grid-cols-2">
            <Field label="Marca">
              <Input value={info.brand} maxLength={80} disabled={!canEdit} onChange={(e) => setInfo({ ...info, brand: e.target.value })} />
            </Field>
            <Field label="Modelo">
              <Input value={info.model} maxLength={80} disabled={!canEdit} onChange={(e) => setInfo({ ...info, model: e.target.value })} />
            </Field>
            <Field label="N° de serie">
              <Input value={info.serialNumber} maxLength={80} disabled={!canEdit} onChange={(e) => setInfo({ ...info, serialNumber: e.target.value })} />
            </Field>
            <Field label="Mantención cada (días)" hint="Por ejemplo 180 para una preventiva semestral.">
              <Input value={info.every} inputMode="numeric" placeholder="Sin mantención" disabled={!canEdit} onChange={(e) => setInfo({ ...info, every: e.target.value.replace(/\D/g, "").slice(0, 4) })} />
            </Field>
            {canEdit ? (
              <div className="sm:col-span-2">
                <Button size="sm" loading={busy === "info"} onClick={() => void saveInfo()}>
                  Guardar ficha
                </Button>
              </div>
            ) : null}
          </section>

          {canEdit ? (
            <section className="rounded-2xl border border-line p-4">
              <h3 className="mb-3 font-semibold text-ink">Registrar mantención hecha</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Fecha">
                  <Input type="date" value={rec.date} max={chileDateString(new Date())} onChange={(e) => setRec({ ...rec, date: e.target.value })} />
                </Field>
                <Field label="Tipo">
                  <Select value={rec.kind} onChange={(v) => setRec({ ...rec, kind: v })} options={MAINTENANCE_KINDS.map((k) => ({ value: k.key, label: k.label }))} />
                </Field>
                <Field label="Quién la hizo" optional>
                  <Input value={rec.provider} maxLength={120} placeholder="Empresa o técnico" onChange={(e) => setRec({ ...rec, provider: e.target.value })} />
                </Field>
                <Field label="Costo" optional>
                  <Input value={rec.cost} inputMode="numeric" placeholder="$" onChange={(e) => setRec({ ...rec, cost: e.target.value.replace(/\D/g, "").slice(0, 10) })} />
                </Field>
                <Field label="Observaciones" optional className="sm:col-span-2">
                  <Textarea value={rec.notes} maxLength={1000} onChange={(e) => setRec({ ...rec, notes: e.target.value })} />
                </Field>
              </div>
              <p className="mt-2 text-xs text-ink-2">Una reparación (correctiva) no mueve la próxima preventiva.</p>
              <div className="mt-3">
                <Button size="sm" loading={busy === "rec"} onClick={() => void record()}>
                  Registrar
                </Button>
              </div>
            </section>
          ) : null}

          <section>
            <h3 className="mb-2 font-semibold text-ink">Historial</h3>
            {data.history.length ? (
              <ul className="divide-y divide-line">
                {data.history.map((h) => (
                  <li key={h.id} className="py-2 text-sm">
                    <p className="font-medium text-ink">
                      {dayOf(h.performedAt)} · {maintenanceKindLabel(h.kind)}
                      {h.cost != null ? ` · ${clp(h.cost)}` : ""}
                    </p>
                    {h.provider || h.notes ? <p className="text-xs text-ink-2">{[h.provider, h.notes].filter(Boolean).join(" · ")}</p> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-2">Todavía no hay mantenciones registradas.</p>
            )}
          </section>
        </div>
      ) : null}
    </SidePanel>
  );
}
