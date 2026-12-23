"use client";

import { useCallback, useEffect, useState } from "react";
import { Paperclip } from "lucide-react";
import { Badge, Button, Field, Input, Select, Textarea } from "@/presentation/ui";
import { Notice } from "@/presentation/ui/zs";
import { SidePanel } from "@/presentation/ui/SidePanel";
import { useToast } from "@/presentation/common/dialogs";
import { MAINTENANCE_KINDS, maintenanceKindLabel } from "@/lib/resources/maintenance";
import { chileDateString } from "@/lib/chileTime";

/** F-029 · Ficha del equipo: datos, cada cuántos días se mantiene, próxima fecha e historial de mantenciones. */

type Detail = {
  resource: { id: string; name: string; kind: string; brand: string | null; model: string | null; serialNumber: string | null; maintenanceEveryDays: number | null; box: string | null; hasPhoto: boolean };
  nextDue: string | null;
  state: "ok" | "soon" | "overdue" | null;
  history: Array<{ id: string; performedAt: string; kind: string; provider: string | null; cost: number | null; notes: string | null; hasCertificate: boolean }>;
};

/** Sube la foto o el certificado. */
async function upload(url: string, file: File) {
  const body = new FormData();
  body.append("file", file);
  const res = await fetch(url, { method: "POST", body });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.ok) throw new Error(j?.error ?? "No se pudo subir el archivo.");
}

/** «Cada cuánto» en palabras; guarda días. */
const EVERY = [{ value: "", label: "No lleva mantención" }, { value: "30", label: "Cada mes" }, { value: "90", label: "Cada 3 meses" }, { value: "180", label: "Cada 6 meses" }, { value: "365", label: "Cada año" }, { value: "730", label: "Cada 2 años" }];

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
  const [busy, setBusy] = useState<"info" | "rec" | "file" | null>(null);
  const [cert, setCert] = useState<File | null>(null);
  const [photoTurn, setPhotoTurn] = useState(0);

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
    setCert(null);
    setRec({ date: chileDateString(new Date()), kind: "PREVENTIVA", provider: "", cost: "", notes: "" });
    void load();
  }, [load]);

  if (!resourceId) return null;

  const saveInfo = async () => {
    const every = info.every.trim();
    if (every && (!/^\d+$/.test(every) || Number(every) < 1 || Number(every) > 1825)) return toast({ tone: "error", message: "Elige cada cuánto se revisa." });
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
      const saved = await send(`/api/resources/${resourceId}/mantenciones`, "POST", {
        date: rec.date,
        kind: rec.kind,
        provider: rec.provider || null,
        cost: cost ? Number(cost) : null,
        notes: rec.notes || null,
      });
      // La mantención ya quedó guardada: si el certificado falla, se dice y se puede subir después desde el historial.
      const failed = cert ? await upload(`/api/resources/${resourceId}/mantenciones/${saved.item.id}/certificado`, cert).then(() => null, (e: Error) => e.message) : null;
      toast(failed ? { tone: "error", message: `Mantención guardada, pero falta el certificado: ${failed}` } : { tone: "success", message: "Listo. Calculamos la próxima fecha." });
      setCert(null);
      setRec({ date: chileDateString(new Date()), kind: "PREVENTIVA", provider: "", cost: "", notes: "" });
      await load();
      onChanged();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo registrar." });
    } finally {
      setBusy(null);
    }
  };

  const sendFile = async (url: string, file: File, done: string) => {
    setBusy("file");
    try {
      await upload(url, file);
      toast({ tone: "success", message: done });
      setPhotoTurn((n) => n + 1);
      await load();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo subir el archivo." });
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
                {data.state === "overdue" ? <Badge tone="danger">Vencida</Badge> : data.state === "soon" ? <Badge tone="warning">Por vencer</Badge> : <Badge tone="success">Al día</Badge>}
              </>
            ) : (
              <span className="text-ink-2">Todavía no tiene mantención programada. Elige cada cuánto se hace y te avisamos antes.</span>
            )}
          </section>

          {canEdit ? (
            <section className="rounded-2xl border border-line p-4">
              <h3 className="mb-3 font-semibold text-ink">Ya se hizo la mantención</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Fecha">
                  <Input type="date" value={rec.date} max={chileDateString(new Date())} onChange={(e) => setRec({ ...rec, date: e.target.value })} />
                </Field>
                <Field label="Quién la hizo">
                  <Input value={rec.provider} maxLength={120} placeholder="Empresa o técnico" onChange={(e) => setRec({ ...rec, provider: e.target.value })} />
                </Field>
              </div>
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-semibold text-accent-strong">Agregar costo, certificado o notas</summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Tipo">
                  <Select value={rec.kind} onChange={(v) => setRec({ ...rec, kind: v })} options={MAINTENANCE_KINDS.map((k) => ({ value: k.key, label: k.label }))} />
                </Field>
                <Field label="Costo" optional>
                  <Input value={rec.cost} inputMode="numeric" placeholder="$" onChange={(e) => setRec({ ...rec, cost: e.target.value.replace(/\D/g, "").slice(0, 10) })} />
                </Field>
                <Field label="Observaciones" optional className="sm:col-span-2">
                  <Textarea value={rec.notes} maxLength={1000} onChange={(e) => setRec({ ...rec, notes: e.target.value })} />
                </Field>
                  <div className="sm:col-span-2"><FileButton label={cert ? cert.name : "Adjuntar certificado (PDF o foto)"} accept="application/pdf,image/jpeg,image/png,image/webp" busy={false} onFile={setCert} /></div>
                </div>
                <p className="mt-2 text-xs text-ink-2">Una reparación no cambia la fecha de la próxima mantención.</p>
              </details>
              <div className="mt-3">
                <Button size="sm" loading={busy === "rec"} onClick={() => void record()}>
                  Guardar y calcular la próxima
                </Button>
              </div>
            </section>
          ) : null}

          <section className="flex flex-wrap items-center gap-4">
            {data.resource.hasPhoto ? (
              // Foto privada servida por la API con sesión: no pasa por el optimizador de imágenes.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/resources/${resourceId}/foto?v=${photoTurn}`} alt={`Foto de ${data.resource.name}`} className="h-28 w-40 rounded-2xl border border-line object-cover" />
            ) : null}
            <div className="text-sm text-ink-2">
              {data.resource.box ? <p>Está en {data.resource.box}</p> : null}
              {canEdit ? <FileButton label={data.resource.hasPhoto ? "Cambiar foto" : "Agregar foto"} accept="image/jpeg,image/png,image/webp" busy={busy === "file"} onFile={(f) => void sendFile(`/api/resources/${resourceId}/foto`, f, "Foto guardada.")} /> : null}
            </div>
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
            <Field label="¿Cada cuánto se revisa?">
              <Select value={info.every} disabled={!canEdit} onChange={(v) => setInfo({ ...info, every: v })} options={[...EVERY, ...(EVERY.some((o) => o.value === info.every) ? [] : [{ value: info.every, label: `Cada ${info.every} días` }])]} />
            </Field>
            {canEdit ? (
              <div className="sm:col-span-2">
                <Button size="sm" loading={busy === "info"} onClick={() => void saveInfo()}>
                  Guardar ficha
                </Button>
              </div>
            ) : null}
          </section>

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
                    {h.hasCertificate ? <a href={`/api/resources/${resourceId}/mantenciones/${h.id}/certificado`} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-accent-strong hover:underline">Ver certificado</a> : canEdit ? <FileButton label="Agregar certificado" accept="application/pdf,image/jpeg,image/png,image/webp" busy={busy === "file"} onFile={(f) => void sendFile(`/api/resources/${resourceId}/mantenciones/${h.id}/certificado`, f, "Certificado guardado.")} /> : null}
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

function FileButton({ label, accept, busy, onFile }: { label: string; accept: string; busy: boolean; onFile: (f: File) => void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-accent-strong focus-within:underline hover:underline">
      <Paperclip className="h-4 w-4" aria-hidden />
      {busy ? "Subiendo…" : label}
      <input
        type="file"
        accept={accept}
        disabled={busy}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onFile(f);
        }}
      />
    </label>
  );
}
