"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, Plus, Search, Send, ShieldAlert, X } from "lucide-react";
import { Badge, Button, EmptyState, Field, Input, ProgressBar, SidePanel, SkeletonRows, Textarea, cn, useConfirm, useToast } from "@/presentation/ui";
import { api, type Task } from "./shared";

type Item = { id: string; label: string; status: "PENDING" | "DONE" | "SKIPPED" | "FAILED"; note: string | null; appointmentId: string | null; patientId: string | null };
type BatchData = { task: Task; subject: string | null; message: string | null; items: Item[] };

const ITEM_BADGE: Record<Item["status"], { label: string; tone: "neutral" | "success" | "warning" | "danger" }> = {
  PENDING: { label: "Pendiente", tone: "neutral" },
  DONE: { label: "Listo", tone: "success" },
  SKIPPED: { label: "Omitido", tone: "warning" },
  FAILED: { label: "No se envió", tone: "danger" },
};

/**
 * Ver un correo a varios pacientes. Si es de envío, se manda a uno o a todos (solo a quien dio consentimiento)
 * y cada ítem se marca solo al enviarse. Si es "Confirmar citas de mañana", cada cita se marca sola al confirmarla.
 */
export function BatchPanel({ taskId, onClose, onChanged }: { taskId: string | null; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState<BatchData | null>(null);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!taskId) return;
    setStatus("loading");
    try {
      const json = await api<{ data: BatchData }>(`/api/tareas/${taskId}/lote`);
      setData(json.data);
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  }, [taskId]);

  useEffect(() => {
    if (taskId) void load();
  }, [taskId, load]);

  const isSend = data?.task.batchAction === "ENVIAR_CORREO";
  const pending = data?.items.filter((i) => i.status === "PENDING" || i.status === "FAILED") ?? [];
  const done = data?.items.filter((i) => i.status !== "PENDING").length ?? 0;
  const total = data?.items.length ?? 0;

  const send = async (itemId?: string) => {
    if (!data) return;
    if (!itemId) {
      const ok = await confirm({
        title: `¿Enviar a ${pending.length} pacientes?`,
        message: `Asunto: "${data.subject}". Solo se envía a quienes aceptaron recibir comunicaciones.`,
        confirmLabel: "Enviar a todos",
      });
      if (!ok) return;
    }
    setBusy(itemId ?? "todos");
    try {
      const json = await api<{ data: { sent: number; failed: number; skipped: number } }>(`/api/tareas/${data.task.id}/lote`, { method: "POST", json: { itemId: itemId ?? null } });
      const r = json.data;
      toast({
        tone: r.failed ? "error" : "success",
        message: `${r.sent} enviados${r.failed ? ` · ${r.failed} no se enviaron` : ""}${r.skipped ? ` · ${r.skipped} omitidos` : ""}.`,
        durationMs: r.failed ? 8000 : 4000,
      });
      await load();
      onChanged();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo enviar." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <SidePanel
      open={Boolean(taskId)}
      onClose={onClose}
      title={data?.task.title ?? "Correo a varios pacientes"}
      description={isSend ? "Envía a uno o a todos. Cada uno se marca solo al enviarse." : "Cada ítem se marca solo cuando se resuelve."}
      width={560}
      footer={
        isSend && pending.length ? (
          <Button icon={Send} loading={busy === "todos"} onClick={() => void send()}>Enviar a todos ({pending.length})</Button>
        ) : undefined
      }
    >
      {status === "loading" ? (
        <SkeletonRows rows={5} label="Cargando la lista" />
      ) : status === "error" || !data ? (
        <EmptyState compact title="No pudimos abrir la lista" action={<Button size="sm" onClick={() => void load()}>Reintentar</Button>} />
      ) : (
        <div className="flex flex-col gap-4">
          <ProgressBar label="Avance" value={done} max={Math.max(1, total)} detail={`${done} de ${total}`} />
          {isSend ? (
            <div className="zs-glass-inner rounded-[16px] px-3.5 py-3 text-sm">
              <p className="font-semibold text-ink">{data.subject}</p>
              <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-ink-2">{data.message}</p>
            </div>
          ) : null}
          <ul className="divide-y divide-line rounded-xl border border-line">
            {data.items.map((it) => {
              const b = it.status === "DONE" && !isSend ? { label: "Confirmada", tone: "success" as const } : it.status === "PENDING" && !isSend ? { label: "Por confirmar", tone: "neutral" as const } : ITEM_BADGE[it.status];
              return (
                <li key={it.id} className="flex items-center gap-3 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className={cn("truncate text-sm font-medium", it.status === "DONE" ? "text-ink-2 line-through decoration-ink-3/60" : "text-ink")}>{it.label}</p>
                    {it.note ? <p className="truncate text-xs text-ink-3">{it.note}</p> : null}
                  </div>
                  <Badge tone={b.tone}>{b.label}</Badge>
                  {isSend && (it.status === "PENDING" || it.status === "FAILED") ? (
                    <Button size="sm" variant="soft" icon={Send} loading={busy === it.id} onClick={() => void send(it.id)}>Enviar</Button>
                  ) : null}
                  {!isSend && it.appointmentId ? (
                    <Button size="sm" variant="ghost" icon={CalendarDays} onClick={() => window.location.assign(`/agenda?cita=${it.appointmentId}`)}>Abrir</Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </SidePanel>
  );
}

type PatientHit = { id: string; firstName: string; lastName: string; email: string | null; communicationsConsent: boolean | null };

/** Correo a varios pacientes: a quiénes, el mensaje y cómo se verá. Se guarda como tarea y se envía después. */
export function NewBatchPanel({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (taskId: string) => void }) {
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<PatientHit[] | null>(null);
  const [picked, setPicked] = useState<PatientHit[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSubject("");
      setMessage("Hola {nombre},\n\n");
      setQ("");
      setHits(null);
      setPicked([]);
      setError(null);
    }
  }, [open]);

  useEffect(() => {
    if (q.trim().length < 2) {
      setHits(null);
      return;
    }
    const t = window.setTimeout(async () => {
      const res = await fetch(`/api/patients?q=${encodeURIComponent(q.trim())}&pageSize=25`).catch(() => null);
      const json = await res?.json().catch(() => null);
      setHits(json?.ok ? json.items : []);
    }, 250);
    return () => window.clearTimeout(t);
  }, [q]);

  const add = (list: PatientHit[]) => setPicked((cur) => [...cur, ...list.filter((p) => !cur.some((c) => c.id === p.id))]);
  const ready = picked.filter((p) => p.communicationsConsent === true && p.email);

  const create = async () => {
    setError(null);
    if (!picked.length) return setError("Agrega al menos un paciente.");
    if (!subject.trim()) return setError("Escribe el asunto del correo.");
    if (!message.trim()) return setError("Escribe el mensaje.");
    setSaving(true);
    try {
      const json = await api<{ item: Task }>("/api/tareas/lote", { method: "POST", json: { title: `Enviar correo: ${subject.trim()}`.slice(0, 200), subject, message, patientIds: picked.map((p) => p.id) } });
      onCreated(json.item.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo crear.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      title="Correo a varios pacientes"
      description="Escribe un solo correo y cada paciente lo recibe con su nombre. Antes de enviar ves la lista completa."
      width={560}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button loading={saving} disabled={!picked.length} onClick={() => void create()}>{picked.length ? `Revisar antes de enviar · ${ready.length === 1 ? "1 lo recibe" : `${ready.length} lo reciben`}` : "Agrega pacientes"}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Pacientes" required>
          <div className="flex flex-col gap-2">
            <Input icon={Search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, RUT o correo" aria-label="Buscar pacientes" />
            {hits && hits.length ? (
              <div className="rounded-xl border border-line">
                <div className="flex items-center justify-between border-b border-line px-3 py-2 text-xs text-ink-2">
                  <span>{hits.length} encontrados</span>
                  <Button size="sm" variant="ghost" icon={Plus} onClick={() => add(hits)}>Agregar todos</Button>
                </div>
                <ul className="max-h-56 divide-y divide-line overflow-y-auto">
                  {hits.map((h) => (
                    <li key={h.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                      <span className="min-w-0 flex-1 truncate text-ink">{h.firstName} {h.lastName}</span>
                      {h.communicationsConsent === true ? null : <Badge tone="warning">Sin consentimiento</Badge>}
                      <Button size="sm" variant="ghost" icon={Plus} disabled={picked.some((p) => p.id === h.id)} onClick={() => add([h])}>Agregar</Button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : hits ? <p className="text-sm text-ink-2">Sin resultados.</p> : null}
          </div>
        </Field>
        {picked.length ? (
          <div>
            <p className="mb-2 text-sm text-ink-2">{picked.length} en la lista · <strong className="text-ink">{ready.length} recibirán el correo</strong></p>
            <ul className="flex flex-wrap gap-2">
              {picked.map((p) => (
                <li key={p.id} className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs", p.communicationsConsent === true && p.email ? "border-line text-ink" : "border-warning/40 text-warning")}>
                  {p.firstName} {p.lastName}
                  <button type="button" aria-label={`Quitar a ${p.firstName}`} onClick={() => setPicked((cur) => cur.filter((c) => c.id !== p.id))} className="rounded-full p-0.5 hover:bg-surface-2">
                    <X className="h-3 w-3" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-sm text-warning">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p>Solo se envía a quienes aceptaron recibir comunicaciones (se registra en la ficha del paciente). Los demás quedan como “Omitido”.</p>
        </div>
        <Field label="Asunto del correo" required>
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Tu presupuesto de tratamiento" />
        </Field>
        <Field label="Mensaje" required hint="{nombre} se cambia por el nombre de cada paciente. No incluyas datos clínicos.">
          <Textarea rows={5} value={message} onChange={(e) => setMessage(e.target.value)} />
        </Field>
        {message.trim() ? (
          <div>
            <p className="mb-2 text-sm font-medium text-ink">Así lo verá {ready[0]?.firstName ?? "cada paciente"}</p>
            <div className="zs-glass-inner rounded-[16px] px-3.5 py-3 text-sm">
              <p className="font-semibold text-ink">{subject.trim() || "(sin asunto)"}</p>
              <p className="mt-1 whitespace-pre-wrap text-ink-2">{message.split("{nombre}").join(ready[0]?.firstName ?? "Ana")}</p>
            </div>
          </div>
        ) : null}
        {error ? <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p> : null}
      </div>
    </SidePanel>
  );
}
