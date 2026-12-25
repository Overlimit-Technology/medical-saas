"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Ban, CheckCheck, FileText, FlaskConical, Paperclip, Plus, Send, Settings2, X } from "lucide-react";
import { CLINICAL_LOCKED_EVENT } from "@/data/consultations/ConsultationsRepository";
import { CLINICAL_UNLOCKED_EVENT } from "@/presentation/clinical/ClinicalLock";
import { ui } from "@/presentation/consultation/consultation.ui";
import { Badge, Button, EmptyState, Field, Input, Select, SidePanel, Textarea, usePrompt, useToast } from "@/presentation/ui";
import { FhirImportError, formatRun, normalizeRun, parseFhirLab } from "@/lib/exams/fhirLabImport";

type ResultValue = { name: string; value: string; unit: string | null; range: string | null; flag: "HIGH" | "LOW" | "ABNORMAL" | null };
type Order = {
  id: string;
  number: number;
  appointmentId: string | null;
  status: "REQUESTED" | "SENT" | "RESULT_RECEIVED" | "REVIEWED" | "CANCELLED";
  statusLabel: string;
  doctorName: string;
  labId: string | null;
  labName: string | null;
  indications: string | null;
  documentId: string | null;
  sentAt: string | null;
  sentVia: string[];
  resultAt: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewNote: string | null;
  cancelReason: string | null;
  createdAt: string;
  progress: { done: number; total: number; partial: boolean; complete: boolean };
  items: { id: string; name: string; code: string | null; resulted: boolean }[];
  results: { id: string; itemIds: string[]; documentId: string | null; values: ResultValue[]; notes: string | null; outOfRange: boolean; createdAt: string; createdBy: string }[];
};
type Setup = { catalog: { id: string; name: string; code: string | null; category: string | null; active: boolean }[]; labs: { id: string; name: string; email: string | null; phone: string | null; active: boolean }[] };

const TONE: Record<Order["status"], "neutral" | "accent" | "success" | "warning" | "danger"> = { REQUESTED: "neutral", SENT: "accent", RESULT_RECEIVED: "warning", REVIEWED: "success", CANCELLED: "danger" };
const VIA: Record<string, string> = { lab: "laboratorio", patient_email: "correo al paciente", hand: "en mano", portal: "portal" };
const FLAG: Record<string, string> = { HIGH: "Alto", LOW: "Bajo", ABNORMAL: "Alterado" };
const day = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "medium" }).format(new Date(iso));
let seq = 1;

async function call<T>(url: string, init?: { method?: string; json?: unknown; form?: FormData }): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, {
      method: init?.method ?? (init?.json !== undefined || init?.form ? "POST" : "GET"),
      headers: init?.json !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init?.form ?? (init?.json !== undefined ? JSON.stringify(init.json) : undefined),
      cache: "no-store",
    });
    const json = await res.json().catch(() => null);
    if (res.status === 423) window.dispatchEvent(new CustomEvent(CLINICAL_LOCKED_EVENT, { detail: { code: json?.code } }));
    if (!res.ok || !json?.ok) return { ok: false, error: json?.error ?? "No se pudo completar. Prueba de nuevo." };
    return { ok: true, data: json as T };
  } catch {
    return { ok: false, error: "Sin conexión. Revisa tu internet y prueba de nuevo." };
  }
}

/**
 * GC04 · Órdenes de examen del paciente: crear (catálogo de la sede o examen libre, laboratorio e indicaciones),
 * entregar o enviar al laboratorio, adjuntar resultados (PDF o valores, también parciales, confirmando que son de este
 * paciente), revisarlos y anular. Lo usan la consulta (con la cita) y la ficha.
 */
export default function ExamOrdersPanel({
  patientId,
  patientName,
  patientRun,
  appointmentId,
  card = false,
  readOnly = false,
}: {
  patientId: string;
  patientName: string;
  patientRun?: string | null;
  appointmentId?: string | null;
  /** Tarjeta de la consulta: a la vista solo lo de hoy; lo anterior se abre al lado. */
  card?: boolean;
  /** Se ve lo pedido, sin pedir ni cambiar nada. */
  readOnly?: boolean;
}) {
  const toast = useToast();
  const prompt = usePrompt();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState<Order | null>(null);
  const [resulting, setResulting] = useState<Order | null>(null);
  const [viewing, setViewing] = useState<{ id: string; title: string } | null>(null);
  const [config, setConfig] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    const r = await call<{ items: Order[]; setup: Setup }>(`/api/patients/${patientId}/exam-orders?setup=1`);
    if (!r.ok) return setError(r.error);
    setError(null);
    setOrders(r.data.items);
    setSetup(r.data.setup);
  }, [patientId]);

  useEffect(() => {
    void load();
    const onUnlock = () => void load();
    window.addEventListener(CLINICAL_UNLOCKED_EVENT, onUnlock);
    return () => window.removeEventListener(CLINICAL_UNLOCKED_EVENT, onUnlock);
  }, [load]);

  const replace = (o: Order) => setOrders((list) => (list ? list.map((x) => (x.id === o.id ? o : x)) : list));

  const review = async (o: Order) => {
    const note = await prompt({ title: `Revisar orden N.º ${o.number}`, message: "Queda quién revisó y cuándo. La nota es opcional y se guarda cifrada.", label: "Nota", multiline: true, confirmLabel: "Marcar revisada", validate: () => null });
    if (note === null) return;
    const r = await call<{ order: Order }>(`/api/exam-orders/${o.id}/review`, { json: { note: note || null } });
    if (!r.ok) return toast({ tone: "error", message: r.error });
    replace(r.data.order);
    toast({ tone: "success", message: "Resultado revisado." });
  };

  const cancel = async (o: Order) => {
    const reason = await prompt({ title: `Anular orden N.º ${o.number}`, label: "Motivo", confirmLabel: "Anular", validate: (v) => (v.trim().length < 3 ? "Escribe el motivo." : null) });
    if (!reason) return;
    const r = await call<{ order: Order }>(`/api/exam-orders/${o.id}/cancel`, { json: { reason } });
    if (!r.ok) return toast({ tone: "error", message: r.error });
    replace(r.data.order);
  };

  const rows = (items: Order[]) => (
    <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
      {items.map((o) => (
        <li key={o.id} className="flex flex-col gap-2 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-ink">N.º {o.number}</span>
            <Badge tone={TONE[o.status]}>{o.status === "RESULT_RECEIVED" && o.progress.partial ? `Resultado parcial (${o.progress.done} de ${o.progress.total})` : o.statusLabel}</Badge>
            {o.results.some((r) => r.outOfRange) ? (
              <Badge tone="danger">
                <AlertTriangle className="mr-1 inline h-3 w-3" aria-hidden />
                Fuera de rango
              </Badge>
            ) : null}
            <span className="text-xs text-ink-3">
              {day(o.createdAt)} · {o.doctorName}
              {o.labName ? ` · ${o.labName}` : ""}
              {o.sentVia.length ? ` · entregada: ${o.sentVia.map((v) => VIA[v] ?? v).join(", ")}` : ""}
            </span>
          </div>
          <p className="text-sm text-ink-2">{o.items.map((i) => `${i.resulted ? "✓ " : ""}${i.name}${i.code ? ` (${i.code})` : ""}`).join(" · ")}</p>
          {o.indications ? <p className="whitespace-pre-wrap text-xs text-ink-3">Indicaciones: {o.indications}</p> : null}
          {o.results.map((r) => (
            <div key={r.id} className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-ink-2">
              <p className="font-medium text-ink">
                Resultado del {day(r.createdAt)} · {r.createdBy}
                {r.itemIds.length < o.items.length ? ` · ${o.items.filter((i) => r.itemIds.includes(i.id)).map((i) => i.name).join(", ")}` : ""}
              </p>
              {r.values.length ? (
                <table className="mt-1 w-full text-left">
                  <tbody>
                    {r.values.map((v, k) => (
                      <tr key={k} className={v.flag ? "font-semibold text-danger" : ""}>
                        <td className="py-0.5 pr-2">{v.name}</td>
                        <td className="py-0.5 pr-2 tabular-nums">
                          {v.value} {v.unit ?? ""}
                        </td>
                        <td className="py-0.5 pr-2 text-ink-3">{v.range ?? ""}</td>
                        <td className="py-0.5">{v.flag ? FLAG[v.flag] : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              {r.notes ? <p className="mt-1 whitespace-pre-wrap">{r.notes}</p> : null}
              {r.documentId ? (
                <button type="button" className="mt-1 inline-flex items-center gap-1 font-medium text-accent-strong hover:underline" onClick={() => setViewing({ id: r.documentId!, title: `Resultado · orden N.º ${o.number}` })}>
                  <FileText className="h-3.5 w-3.5" aria-hidden /> Ver PDF del resultado
                </button>
              ) : null}
            </div>
          ))}
          {o.reviewedAt ? <p className="text-xs text-success">Revisada el {day(o.reviewedAt)} por {o.reviewedBy}{o.reviewNote ? `: ${o.reviewNote}` : ""}</p> : null}
          {o.cancelReason ? <p className="text-xs text-ink-3">Anulada: {o.cancelReason}</p> : null}
          <div className="flex flex-wrap gap-1.5">
            {o.documentId ? <Button size="sm" variant="ghost" icon={FileText} onClick={() => setViewing({ id: o.documentId!, title: `Orden de examen N.º ${o.number}` })}>Orden</Button> : null}
            {!readOnly && (o.status === "REQUESTED" || o.status === "SENT") ? <Button size="sm" variant="secondary" icon={Send} onClick={() => setSending(o)}>Entregar o enviar</Button> : null}
            {!readOnly && o.status !== "CANCELLED" ? <Button size="sm" variant="secondary" icon={Paperclip} onClick={() => setResulting(o)}>Adjuntar resultado</Button> : null}
            {!readOnly && o.status === "RESULT_RECEIVED" ? <Button size="sm" icon={CheckCheck} onClick={() => void review(o)}>Marcar revisada</Button> : null}
            {!readOnly && (o.status === "REQUESTED" || o.status === "SENT") ? <Button size="sm" variant="ghost" icon={Ban} onClick={() => void cancel(o)}>Anular</Button> : null}
          </div>
        </li>
      ))}
    </ul>
  );

  const panels = (
    <>
      <CreateOrderPanel open={creating} setup={setup} patientId={patientId} appointmentId={appointmentId ?? null} onClose={() => setCreating(false)} onCreated={(o) => { setOrders((l) => [o, ...(l ?? [])]); setCreating(false); }} />
      <SendOrderPanel order={sending} hasLabEmail={Boolean(sending?.labId && setup?.labs.find((l) => l.id === sending.labId)?.email)} onClose={() => setSending(null)} onDone={(o) => { replace(o); setSending(null); }} />
      <ResultPanel order={resulting} patientId={patientId} patientName={patientName} patientRun={patientRun ?? null} onClose={() => setResulting(null)} onDone={(o) => { replace(o); setResulting(null); }} />
      <ConfigPanel open={config} setup={setup} onClose={() => setConfig(false)} onChange={() => void load()} />
      <SidePanel open={Boolean(viewing)} onClose={() => setViewing(null)} width={760} title={viewing?.title ?? "Documento"}>
        {viewing ? <iframe src={`/api/patients/${patientId}/documents/${viewing.id}/file`} title={viewing.title} className="h-[70vh] w-full rounded-xl border border-line bg-white" /> : null}
      </SidePanel>
    </>
  );

  if (card) {
    const today = (orders ?? []).filter((o) => o.appointmentId === appointmentId);
    const earlier = (orders ?? []).filter((o) => o.appointmentId !== appointmentId);
    const waiting = earlier.filter((o) => o.status === "RESULT_RECEIVED").length;
    if (!error && orders && !orders.length && readOnly) return null;
    return (
      <section aria-labelledby="exam-orders" className={`${ui.card} !p-4`}>
        <div className="flex min-h-9 items-center justify-between gap-2">
          <h2 id="exam-orders" className={ui.cardTitle}>Exámenes</h2>
          {readOnly ? null : (
            <button type="button" onClick={() => setCreating(true)} disabled={!setup} className={ui.soft}>
              <Plus size={14} aria-hidden /> Pedir examen
            </button>
          )}
        </div>
        {error ? <p role="alert" className="mt-2 text-[13.5px] text-danger">{error}</p> : null}
        {!orders && !error ? <p className="mt-2 text-[13.5px] text-ink-3">Cargando exámenes…</p> : null}
        {today.length ? (
          <ul className="mt-2 flex flex-col gap-2">
            {today.map((o) => (
              <li key={o.id} className="rounded-xl bg-surface-2 px-3 py-2.5 text-[13.5px]">
                <p className={o.status === "CANCELLED" ? "text-ink-3 line-through" : "font-semibold text-ink"}>{o.items.map((i) => i.name).join(" · ")}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
                  <span className="text-ink-3">N.º {o.number} · {o.statusLabel}</span>
                  {o.documentId ? <button type="button" onClick={() => setViewing({ id: o.documentId!, title: `Orden de examen N.º ${o.number}` })} className="min-h-8 font-semibold text-accent-strong hover:underline">Ver PDF</button> : null}
                  {!readOnly && (o.status === "REQUESTED" || o.status === "SENT") ? <button type="button" onClick={() => setSending(o)} className="min-h-8 font-semibold text-accent-strong hover:underline">Entregar</button> : null}
                  {!readOnly && (o.status === "REQUESTED" || o.status === "SENT") ? <button type="button" onClick={() => void cancel(o)} className="min-h-8 font-medium text-ink-2 hover:text-ink hover:underline">Anular</button> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        {earlier.length ? (
          <button type="button" onClick={() => setShowAll(true)} className={`mt-2 min-h-8 text-[13px] font-semibold hover:underline ${waiting ? "text-warning" : "text-accent-strong"}`}>
            {waiting ? (waiting === 1 ? "Hay 1 resultado por revisar" : `Hay ${waiting} resultados por revisar`) : `Ver los anteriores (${earlier.length})`}
          </button>
        ) : null}
        <SidePanel
          open={showAll}
          onClose={() => setShowAll(false)}
          width={620}
          title="Exámenes anteriores"
          footer={readOnly ? undefined : <Button variant="ghost" icon={Settings2} disabled={!setup} onClick={() => setConfig(true)}>Exámenes y laboratorios que se ofrecen</Button>}
        >
          {rows(earlier)}
        </SidePanel>
        {panels}
      </section>
    );
  }

  return (
    <section aria-labelledby="exam-orders" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="exam-orders" className="flex items-center gap-2 text-sm font-semibold text-ink">
          <FlaskConical className="h-4 w-4 text-ink-3" aria-hidden /> Órdenes de examen
        </h3>
        <div className="flex gap-1.5">
          <Button size="sm" variant="ghost" icon={Settings2} onClick={() => setConfig(true)} disabled={!setup}>Exámenes y laboratorios</Button>
          <Button size="sm" icon={Plus} onClick={() => setCreating(true)} disabled={!setup}>Pedir examen</Button>
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-danger">{error}</p>
      ) : !orders ? (
        <p className="text-sm text-ink-3">Cargando órdenes…</p>
      ) : !orders.length ? (
        <EmptyState compact icon={FlaskConical} title="Sin órdenes de examen" />
      ) : (
        rows(orders)
      )}
      {panels}
    </section>
  );
}

function CreateOrderPanel({ open, setup, patientId, appointmentId, onClose, onCreated }: { open: boolean; setup: Setup | null; patientId: string; appointmentId: string | null; onClose: () => void; onCreated: (o: Order) => void }) {
  const [items, setItems] = useState<{ key: number; catalogItemId: string | null; name: string; code: string }[]>([]);
  const [labId, setLabId] = useState("");
  const [indications, setIndications] = useState("");
  const [freeName, setFreeName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setItems([]);
      setLabId("");
      setIndications("");
      setFreeName("");
      setError(null);
    }
  }, [open]);

  const add = (id: string) => {
    const c = setup?.catalog.find((x) => x.id === id);
    if (!c || items.some((i) => i.catalogItemId === id)) return;
    setItems([...items, { key: seq++, catalogItemId: c.id, name: c.name, code: c.code ?? "" }]);
  };

  const save = async () => {
    if (!items.length) return setError("Elige al menos un examen.");
    setBusy(true);
    setError(null);
    const r = await call<{ order: Order }>(`/api/patients/${patientId}/exam-orders`, {
      json: { appointmentId, labId: labId || null, indications: indications.trim() || null, items: items.map((i) => ({ catalogItemId: i.catalogItemId, name: i.name, code: i.code || null })) },
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onCreated(r.data.order);
  };

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      width={620}
      title="Orden de examen"
      description="Queda en PDF, con tu nombre, en los documentos de la persona."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button loading={busy} onClick={() => void save()}>Crear orden</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Exámenes del catálogo">
          <Select value="" onChange={add} placeholder={setup?.catalog.length ? "Agregar examen" : "El catálogo está vacío"} options={(setup?.catalog ?? []).filter((c) => c.active).map((c) => ({ value: c.id, label: c.name, hint: c.code ?? c.category ?? undefined }))} />
        </Field>
        <div className="flex gap-2">
          <Input aria-label="Examen que no está en el catálogo" value={freeName} maxLength={160} onChange={(e) => setFreeName(e.target.value)} placeholder="Otro examen (texto libre)" />
          <Button
            variant="secondary"
            icon={Plus}
            onClick={() => {
              if (!freeName.trim()) return;
              setItems([...items, { key: seq++, catalogItemId: null, name: freeName.trim(), code: "" }]);
              setFreeName("");
            }}
          >
            Agregar
          </Button>
        </div>
        {items.length ? (
          <ul className="flex flex-col gap-1.5">
            {items.map((i) => (
              <li key={i.key} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm">
                <span className="flex-1 text-ink">{i.name}</span>
                {i.code ? <span className="text-xs text-ink-3">{i.code}</span> : null}
                <button type="button" aria-label={`Quitar ${i.name}`} className="rounded p-1 text-ink-3 hover:text-danger" onClick={() => setItems(items.filter((x) => x.key !== i.key))}>
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <Field label="Laboratorio" optional hint="Para enviarle la orden por correo.">
          <Select value={labId} onChange={setLabId} placeholder="Sin laboratorio" options={[{ value: "", label: "Sin laboratorio" }, ...(setup?.labs ?? []).filter((l) => l.active).map((l) => ({ value: l.id, label: l.name, hint: l.email ?? "sin correo" }))]} />
        </Field>
        <Field label="Indicaciones" optional hint="Ayuno, preparación u otras. Se guardan cifradas.">
          <Textarea rows={3} maxLength={2000} value={indications} onChange={(e) => setIndications(e.target.value)} />
        </Field>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      </div>
    </SidePanel>
  );
}

function SendOrderPanel({ order, hasLabEmail, onClose, onDone }: { order: Order | null; hasLabEmail: boolean; onClose: () => void; onDone: (o: Order) => void }) {
  const [via, setVia] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (order) {
      setVia(hasLabEmail ? ["lab"] : ["hand"]);
      setError(null);
    }
  }, [order, hasLabEmail]);
  const options = [
    { id: "lab", label: order?.labName ? `Enviar por correo a ${order.labName}` : "Enviar al laboratorio (la orden no tiene uno)", disabled: !hasLabEmail },
    { id: "patient_email", label: "Enviar por correo al paciente", disabled: false },
    { id: "portal", label: "Publicar en el portal del paciente", disabled: false },
    { id: "hand", label: "Entregada en mano (impresa)", disabled: false },
  ];
  const send = async () => {
    if (!order || !via.length) return setError("Elige cómo entregarla.");
    setBusy(true);
    const r = await call<{ order: Order }>(`/api/exam-orders/${order.id}/send`, { json: { via } });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onDone(r.data.order);
  };
  return (
    <SidePanel
      open={Boolean(order)}
      onClose={onClose}
      title={order ? `Entregar orden N.º ${order.number}` : "Entregar orden"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button loading={busy} icon={Send} onClick={() => void send()}>Listo</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {options.map((o) => (
          <label key={o.id} className={`flex items-start gap-2 text-sm ${o.disabled ? "text-ink-3" : "text-ink"}`}>
            <input type="checkbox" disabled={o.disabled} className="mt-0.5 h-4 w-4 accent-[var(--accent)]" checked={via.includes(o.id)} onChange={(e) => setVia(e.target.checked ? [...via, o.id] : via.filter((v) => v !== o.id))} />
            {o.label}
          </label>
        ))}
        <p className="text-xs text-ink-3">HL7 o FHIR con laboratorios llega más adelante.</p>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      </div>
    </SidePanel>
  );
}

type ValueRow = { key: number; name: string; value: string; unit: string; range: string; flag: string };

function ResultPanel({ order, patientId, patientName, patientRun, onClose, onDone }: { order: Order | null; patientId: string; patientName: string; patientRun: string | null; onClose: () => void; onDone: (o: Order) => void }) {
  const [itemIds, setItemIds] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [values, setValues] = useState<ValueRow[]>([]);
  const [notes, setNotes] = useState("");
  const [outOfRange, setOutOfRange] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fhir, setFhir] = useState<{ info: string; mismatch: string | null } | null>(null);

  // F-023: el archivo FHIR se lee en el navegador y solo llena el formulario; se guarda al confirmar, como siempre.
  const importFhir = async (f: File | null) => {
    if (!f) return;
    setError(null);
    setFhir(null);
    try {
      if (f.size > 2 * 1024 * 1024) throw new FhirImportError("El archivo pesa más de 2 MB.");
      let json: unknown;
      try {
        json = JSON.parse(await f.text());
      } catch {
        throw new FhirImportError("El archivo no es un JSON válido.");
      }
      const r = parseFhirLab(json);
      setValues(r.values.map((v) => ({ key: seq++, name: v.name, value: v.value, unit: v.unit ?? "", range: v.range ?? "", flag: v.flag ?? "" })));
      if (r.notes) setNotes((prev) => (prev.trim() ? `${prev.trim()}\n${r.notes}` : r.notes ?? "").slice(0, 2000));
      setOutOfRange(r.outOfRange);
      const date = r.issued ? new Date(r.issued) : null;
      const when = date && !Number.isNaN(date.getTime()) ? ` del informe del ${date.toLocaleDateString("es-CL", { timeZone: "America/Santiago" })}` : "";
      const own = normalizeRun(patientRun);
      setFhir({
        info: `Se leyeron ${r.values.length} ${r.values.length === 1 ? "valor" : "valores"}${when}${r.skipped ? ` (quedaron fuera ${r.skipped} por el máximo)` : ""}. Revísalos antes de guardar.`,
        mismatch: r.patient.run && own && r.patient.run !== own ? `El archivo es de RUT ${formatRun(r.patient.run)}${r.patient.name ? ` (${r.patient.name})` : ""}, no de ${patientName}. No lo guardes si no corresponde.` : null,
      });
    } catch (err) {
      setError(err instanceof FhirImportError ? err.message : "No se pudo leer el archivo FHIR.");
    }
  };

  useEffect(() => {
    if (order) {
      const pending = order.items.filter((i) => !i.resulted).map((i) => i.id);
      setItemIds(pending.length ? pending : order.items.map((i) => i.id));
      setFile(null);
      setValues([]);
      setNotes("");
      setOutOfRange(false);
      setConfirm(false);
      setError(null);
      setFhir(null);
    }
  }, [order]);

  const save = async () => {
    if (!order) return;
    if (!confirm) return setError("Confirma que el resultado es de este paciente.");
    if (!file && !values.some((v) => v.name.trim() || v.value.trim()) && !notes.trim()) return setError("Adjunta el PDF o escribe los valores.");
    const form = new FormData();
    form.set(
      "data",
      JSON.stringify({
        patientId,
        confirmPatient: true,
        itemIds,
        values: values.map((v) => ({ name: v.name, value: v.value, unit: v.unit, range: v.range, flag: v.flag || null })),
        notes: notes.trim() || null,
        outOfRange,
      }),
    );
    if (file) form.set("file", file);
    setBusy(true);
    setError(null);
    const r = await call<{ order: Order }>(`/api/exam-orders/${order.id}/results`, { form });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onDone(r.data.order);
  };

  return (
    <SidePanel
      open={Boolean(order)}
      onClose={onClose}
      width={680}
      title={order ? `Resultado · orden N.º ${order.number}` : "Resultado"}
      description="Puede ser parcial: marca a qué exámenes corresponde. Avisa al profesional que pidió la orden."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button loading={busy} icon={Paperclip} onClick={() => void save()}>Guardar resultado</Button>
        </>
      }
    >
      {order ? (
        <div className="flex flex-col gap-4 text-sm">
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1 font-medium text-ink-2">Exámenes que cubre</legend>
            {order.items.map((i) => (
              <label key={i.id} className="flex items-center gap-2 text-ink">
                <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={itemIds.includes(i.id)} onChange={(e) => setItemIds(e.target.checked ? [...itemIds, i.id] : itemIds.filter((x) => x !== i.id))} />
                {i.name}
                {i.resulted ? <span className="text-xs text-ink-3">(ya tiene resultado)</span> : null}
              </label>
            ))}
          </fieldset>
          <Field label="PDF del resultado" optional hint="Solo PDF, hasta 15 MB.">
            <input type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm text-ink-2 file:mr-3 file:rounded-full file:border-0 file:bg-surface-2 file:px-3 file:py-1.5 file:text-ink" />
          </Field>
          <Field label="Archivo FHIR del laboratorio" optional hint="JSON en FHIR R4 (DiagnosticReport u Observation). Llena los valores de abajo; nada se guarda hasta que confirmes.">
            <input
              type="file"
              accept=".json,application/json,application/fhir+json"
              onChange={(e) => {
                void importFhir(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
              className="text-sm text-ink-2 file:mr-3 file:rounded-full file:border-0 file:bg-surface-2 file:px-3 file:py-1.5 file:text-ink"
            />
          </Field>
          {fhir ? (
            <div role="status" className="flex flex-col gap-1">
              <p className="text-ink-2">{fhir.info}</p>
              {fhir.mismatch ? (
                <p className="flex items-start gap-1.5 rounded-xl border border-danger/30 bg-danger-soft p-2.5 text-danger">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {fhir.mismatch}
                </p>
              ) : null}
            </div>
          ) : null}
          <div className="flex flex-col gap-2">
            <span className="font-medium text-ink-2">Valores (opcional, se guardan cifrados)</span>
            {values.map((v, k) => (
              <div key={v.key} className="grid grid-cols-[1fr_90px_70px_100px_96px_28px] items-center gap-1.5">
                <Input aria-label={`Parámetro ${k + 1}`} placeholder="Parámetro" value={v.name} onChange={(e) => setValues(values.map((x) => (x.key === v.key ? { ...x, name: e.target.value } : x)))} />
                <Input aria-label={`Valor ${k + 1}`} placeholder="Valor" value={v.value} onChange={(e) => setValues(values.map((x) => (x.key === v.key ? { ...x, value: e.target.value } : x)))} />
                <Input aria-label={`Unidad ${k + 1}`} placeholder="Unidad" value={v.unit} onChange={(e) => setValues(values.map((x) => (x.key === v.key ? { ...x, unit: e.target.value } : x)))} />
                <Input aria-label={`Rango ${k + 1}`} placeholder="Rango" value={v.range} onChange={(e) => setValues(values.map((x) => (x.key === v.key ? { ...x, range: e.target.value } : x)))} />
                <Select value={v.flag} onChange={(f) => setValues(values.map((x) => (x.key === v.key ? { ...x, flag: f } : x)))} options={[{ value: "", label: "Normal" }, { value: "HIGH", label: "Alto" }, { value: "LOW", label: "Bajo" }, { value: "ABNORMAL", label: "Alterado" }]} ariaLabel={`Marca ${k + 1}`} />
                <button type="button" aria-label={`Quitar valor ${k + 1}`} className="rounded p-1 text-ink-3 hover:text-danger" onClick={() => setValues(values.filter((x) => x.key !== v.key))}>
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>
            ))}
            <Button size="sm" variant="ghost" icon={Plus} onClick={() => setValues([...values, { key: seq++, name: "", value: "", unit: "", range: "", flag: "" }])}>
              Agregar valor
            </Button>
          </div>
          <Field label="Observaciones" optional>
            <Textarea rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <label className="flex items-center gap-2 text-ink">
            <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={outOfRange} onChange={(e) => setOutOfRange(e.target.checked)} />
            Hay valores fuera de rango
          </label>
          <label className="flex items-start gap-2 rounded-xl border border-line bg-warning-soft p-3 text-ink">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--accent)]" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
            <span>
              Revisé que el resultado es de <b>{patientName}</b>
              {patientRun ? ` (RUT ${patientRun})` : ""}: el nombre y el RUT del documento coinciden.
            </span>
          </label>
          {error ? <p role="alert" className="text-danger">{error}</p> : null}
        </div>
      ) : null}
    </SidePanel>
  );
}

function ConfigPanel({ open, setup, onClose, onChange }: { open: boolean; setup: Setup | null; onClose: () => void; onChange: () => void }) {
  const toast = useToast();
  const [exam, setExam] = useState({ name: "", code: "", category: "" });
  const [lab, setLab] = useState({ name: "", email: "", phone: "" });
  const saveExam = async () => {
    const r = await call(`/api/exam-orders/catalog`, { json: { name: exam.name, code: exam.code || null, category: exam.category || null } });
    if (!r.ok) return toast({ tone: "error", message: r.error });
    setExam({ name: "", code: "", category: "" });
    onChange();
  };
  const saveLab = async () => {
    const r = await call(`/api/exam-orders/labs`, { json: { name: lab.name, email: lab.email || null, phone: lab.phone || null } });
    if (!r.ok) return toast({ tone: "error", message: r.error });
    setLab({ name: "", email: "", phone: "" });
    onChange();
  };
  const toggleExam = async (c: Setup["catalog"][number]) => {
    const r = await call(`/api/exam-orders/catalog`, { json: { id: c.id, name: c.name, code: c.code, category: c.category, active: !c.active } });
    if (!r.ok) toast({ tone: "error", message: r.error });
    onChange();
  };
  const toggleLab = async (l: Setup["labs"][number]) => {
    const r = await call(`/api/exam-orders/labs`, { json: { id: l.id, name: l.name, email: l.email, phone: l.phone, active: !l.active } });
    if (!r.ok) toast({ tone: "error", message: r.error });
    onChange();
  };
  return (
    <SidePanel open={open} onClose={onClose} width={620} title="Catálogo de exámenes y laboratorios" description="Los usa toda la sede al pedir órdenes.">
      <div className="flex flex-col gap-6 text-sm">
        <section className="flex flex-col gap-2">
          <h4 className="font-semibold text-ink">Exámenes</h4>
          <div className="grid grid-cols-[1fr_100px_120px_auto] gap-1.5">
            <Input aria-label="Nombre del examen" placeholder="Nombre" value={exam.name} onChange={(e) => setExam({ ...exam, name: e.target.value })} />
            <Input aria-label="Código del examen" placeholder="Código" value={exam.code} onChange={(e) => setExam({ ...exam, code: e.target.value })} />
            <Input aria-label="Categoría del examen" placeholder="Categoría" value={exam.category} onChange={(e) => setExam({ ...exam, category: e.target.value })} />
            <Button size="sm" icon={Plus} onClick={() => void saveExam()} disabled={!exam.name.trim()}>Agregar</Button>
          </div>
          <ul className="flex flex-col divide-y divide-line">
            {(setup?.catalog ?? []).map((c) => (
              <li key={c.id} className="flex items-center gap-2 py-1.5">
                <span className={`flex-1 ${c.active ? "text-ink" : "text-ink-3 line-through"}`}>{c.name}</span>
                <span className="text-xs text-ink-3">{[c.code, c.category].filter(Boolean).join(" · ")}</span>
                <Button size="sm" variant="ghost" onClick={() => void toggleExam(c)}>{c.active ? "Desactivar" : "Activar"}</Button>
              </li>
            ))}
          </ul>
        </section>
        <section className="flex flex-col gap-2">
          <h4 className="font-semibold text-ink">Laboratorios</h4>
          <div className="grid grid-cols-[1fr_1fr_110px_auto] gap-1.5">
            <Input aria-label="Nombre del laboratorio" placeholder="Nombre" value={lab.name} onChange={(e) => setLab({ ...lab, name: e.target.value })} />
            <Input aria-label="Correo del laboratorio" type="email" placeholder="Correo" value={lab.email} onChange={(e) => setLab({ ...lab, email: e.target.value })} />
            <Input aria-label="Teléfono del laboratorio" placeholder="Teléfono" value={lab.phone} onChange={(e) => setLab({ ...lab, phone: e.target.value })} />
            <Button size="sm" icon={Plus} onClick={() => void saveLab()} disabled={!lab.name.trim()}>Agregar</Button>
          </div>
          <ul className="flex flex-col divide-y divide-line">
            {(setup?.labs ?? []).map((l) => (
              <li key={l.id} className="flex items-center gap-2 py-1.5">
                <span className={`flex-1 ${l.active ? "text-ink" : "text-ink-3 line-through"}`}>{l.name}</span>
                <span className="text-xs text-ink-3">{[l.email, l.phone].filter(Boolean).join(" · ") || "sin correo"}</span>
                <Button size="sm" variant="ghost" onClick={() => void toggleLab(l)}>{l.active ? "Desactivar" : "Activar"}</Button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </SidePanel>
  );
}
