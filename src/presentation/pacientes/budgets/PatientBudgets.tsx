"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Copy, FilePlus2, FileText, Pencil, Plus, Send, Trash2, X } from "lucide-react";
import { Badge, Button, Card, CardHeader, DateField, EmptyState, Field, Input, Select, SidePanel, Textarea, formatCLP, useConfirm, useToast } from "@/presentation/ui";
import { BudgetMathError, computeBudget, exceedsDiscountLimit, type BudgetDiscount } from "@/lib/budgets/budgetMath";

type Item = { id: string; treatmentId: string | null; stage: string | null; description: string; quantity: number; unitPrice: number; discountAmount: number; total: number; accepted: boolean; billed: number; pending: number };
type Budget = {
  id: string;
  number: number;
  title: string;
  status: "DRAFT" | "SENT" | "ACCEPTED" | "REJECTED" | "EXPIRED";
  statusLabel: string;
  subtotal: number;
  discountTotal: number;
  total: number;
  acceptedTotal: number;
  discount: BudgetDiscount | null;
  validUntil: string;
  validUntilDay: string;
  paymentTerms: string | null;
  notes: string | null;
  treatmentPlanId: string | null;
  sentAt: string | null;
  sentVia: string[];
  acceptedAt: string | null;
  acceptedVia: string | null;
  acceptedName: string | null;
  rejectedAt: string | null;
  rejectReason: string | null;
  items: Item[];
};
type Setup = {
  treatments: { id: string; name: string; price: number }[];
  plans: { id: string; name: string; lines: { treatmentId: string; stage: string; description: string; quantity: number; unitPrice: number }[] }[];
  discountLimitPercent: number;
  isAdmin: boolean;
  defaultValidUntil: string;
};
type Line = { key: number; treatmentId: string | null; stage: string; description: string; quantity: string; unitPrice: string };
type Draft = { id: string | null; title: string; planId: string; lines: Line[]; discountOn: boolean; discount: { kind: "PERCENT" | "AMOUNT"; value: string; reason: string }; validUntil: string; paymentTerms: string; notes: string };

const TONE: Record<Budget["status"], "neutral" | "accent" | "success" | "warning" | "danger"> = { DRAFT: "neutral", SENT: "accent", ACCEPTED: "success", REJECTED: "danger", EXPIRED: "warning" };
const VIA: Record<string, string> = { email: "correo", whatsapp: "WhatsApp", portal: "portal", PORTAL: "el portal", LINK: "el enlace", STAFF: "recepción" };
const day = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "medium" }).format(new Date(iso));
const num = (v: string) => Number(v.replace(/[^0-9]/g, "")) || 0;
let seq = 1;

async function call<T>(url: string, init?: { method?: string; json?: unknown }): Promise<{ ok: true; data: T } | { ok: false; error: string; code?: string }> {
  try {
    const res = await fetch(url, { method: init?.method ?? "GET", headers: init?.json !== undefined ? { "Content-Type": "application/json" } : undefined, body: init?.json !== undefined ? JSON.stringify(init.json) : undefined, cache: "no-store" });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) return { ok: false, error: json?.error ?? "No se pudo completar. Prueba de nuevo.", code: json?.code };
    return { ok: true, data: json as T };
  } catch {
    return { ok: false, error: "Sin conexión. Revisa tu internet y prueba de nuevo." };
  }
}

const emptyDraft = (setup: Setup | null): Draft => ({
  id: null,
  title: "",
  planId: "",
  lines: [],
  discountOn: false,
  discount: { kind: "PERCENT", value: "", reason: "" },
  validUntil: setup?.defaultValidUntil ?? "",
  paymentTerms: "",
  notes: "",
});

/**
 * GC08 · Presupuestos del paciente en Ficha › Tratamientos: crear (ítems del plan por etapas con el precio del catálogo,
 * descuento con el tope de la caja, vigencia y condiciones), ver el PDF, enviarlo y registrar la respuesta.
 */
export default function PatientBudgets({ patientId, canEdit }: { patientId: string; canEdit: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState<Budget[] | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [needAuth, setNeedAuth] = useState(false);
  const [auth, setAuth] = useState({ email: "", password: "" });
  const [saving, setSaving] = useState(false);
  const [pdf, setPdf] = useState<Budget | null>(null);
  const [sending, setSending] = useState<Budget | null>(null);
  const [answering, setAnswering] = useState<Budget | null>(null);

  const load = useCallback(async () => {
    const r = await call<{ items: Budget[]; setup: Setup | null }>(`/api/patients/${patientId}/budgets?setup=1`);
    if (!r.ok) return setError(r.error);
    setError(null);
    setItems(r.data.items);
    setSetup(r.data.setup);
  }, [patientId]);

  useEffect(() => {
    void load();
  }, [load]);

  const totals = useMemo(() => {
    if (!draft || !draft.lines.length) return null;
    try {
      const discount = draft.discountOn && num(draft.discount.value) > 0 ? { kind: draft.discount.kind, value: num(draft.discount.value), reason: draft.discount.reason || "-" } : null;
      return { ok: true as const, ...computeBudget(draft.lines.map((l) => ({ treatmentId: l.treatmentId, stage: l.stage, description: l.description || "-", quantity: num(l.quantity), unitPrice: num(l.unitPrice) })), discount) };
    } catch (e) {
      return { ok: false as const, error: e instanceof BudgetMathError ? e.message : "Revisa los montos." };
    }
  }, [draft]);
  const overLimit = Boolean(totals?.ok && setup && !setup.isAdmin && totals.discountTotal > 0 && exceedsDiscountLimit(totals.discountPercent, setup.discountLimitPercent));

  const openNew = () => {
    setFormError(null);
    setNeedAuth(false);
    setAuth({ email: "", password: "" });
    const d = emptyDraft(setup);
    // Si hay un solo plan activo, sus etapas ya vienen cargadas.
    const plan = setup?.plans.length === 1 ? setup.plans[0] : null;
    if (plan) {
      d.planId = plan.id;
      d.title = plan.name;
      d.lines = plan.lines.map((l) => ({ key: seq++, treatmentId: l.treatmentId, stage: l.stage, description: l.description, quantity: String(l.quantity), unitPrice: String(l.unitPrice) }));
    }
    setDraft(d);
  };

  const openEdit = (b: Budget) => {
    setFormError(null);
    setNeedAuth(false);
    setDraft({
      id: b.id,
      title: b.title,
      planId: b.treatmentPlanId ?? "",
      lines: b.items.map((i) => ({ key: seq++, treatmentId: i.treatmentId, stage: i.stage ?? "", description: i.description, quantity: String(i.quantity), unitPrice: String(i.unitPrice) })),
      discountOn: Boolean(b.discount),
      discount: b.discount ? { kind: b.discount.kind, value: String(b.discount.value), reason: b.discount.reason } : { kind: "PERCENT", value: "", reason: "" },
      validUntil: b.validUntilDay,
      paymentTerms: b.paymentTerms ?? "",
      notes: b.notes ?? "",
    });
  };

  const pickPlan = (planId: string) => {
    if (!draft) return;
    const plan = setup?.plans.find((p) => p.id === planId);
    setDraft({
      ...draft,
      planId,
      title: draft.title || plan?.name || "",
      lines: plan ? plan.lines.map((l) => ({ key: seq++, treatmentId: l.treatmentId, stage: l.stage, description: l.description, quantity: String(l.quantity), unitPrice: String(l.unitPrice) })) : draft.lines,
    });
  };

  const addTreatment = (treatmentId: string) => {
    if (!draft) return;
    const t = setup?.treatments.find((x) => x.id === treatmentId);
    if (!t) return;
    setDraft({ ...draft, lines: [...draft.lines, { key: seq++, treatmentId: t.id, stage: `Etapa ${draft.lines.length + 1}`, description: t.name, quantity: "1", unitPrice: String(t.price) }] });
  };

  const setLine = (key: number, patch: Partial<Line>) => draft && setDraft({ ...draft, lines: draft.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) });

  const save = async () => {
    if (!draft) return;
    if (!draft.lines.length) return setFormError("Agrega al menos un ítem.");
    if (totals && !totals.ok) return setFormError(totals.error);
    if (draft.discountOn && num(draft.discount.value) > 0 && !draft.discount.reason.trim()) return setFormError("Escribe el motivo del descuento.");
    setSaving(true);
    setFormError(null);
    const body = {
      patientId,
      treatmentPlanId: draft.planId || null,
      title: draft.title.trim() || null,
      lines: draft.lines.map((l) => ({ treatmentId: l.treatmentId, stage: l.stage.trim() || null, description: l.description.trim(), quantity: num(l.quantity), unitPrice: num(l.unitPrice) })),
      discount: draft.discountOn && num(draft.discount.value) > 0 ? { kind: draft.discount.kind, value: num(draft.discount.value), reason: draft.discount.reason.trim() } : null,
      validUntil: draft.validUntil || null,
      paymentTerms: draft.paymentTerms.trim() || null,
      notes: draft.notes.trim() || null,
      authorization: needAuth ? auth : null,
    };
    const r = draft.id ? await call(`/api/budgets/${draft.id}`, { method: "PATCH", json: body }) : await call(`/api/patients/${patientId}/budgets`, { method: "POST", json: body });
    setSaving(false);
    if (!r.ok) {
      if (r.code === "AUTH_REQUIRED") setNeedAuth(true);
      return setFormError(r.error);
    }
    toast({ tone: "success", message: draft.id ? "Presupuesto guardado." : "Presupuesto creado como borrador." });
    setDraft(null);
    await load();
  };

  const discard = async (b: Budget) => {
    const ok = await confirm({ title: "Borrar borrador", message: `Se borra el borrador del presupuesto N.º ${b.number}. Lo enviado no se puede borrar.`, confirmLabel: "Borrar", tone: "danger" });
    if (!ok) return;
    const r = await call(`/api/budgets/${b.id}`, { method: "DELETE" });
    if (!r.ok) toast({ tone: "error", message: r.error });
    await load();
  };

  return (
    <Card padded={false} className="overflow-hidden">
      <div className="px-5 pt-5">
        <CardHeader
          title="Presupuestos"
          description="Con los precios del catálogo; al aceptarlo, las etapas quedan listas para agendar y cobrar."
          action={canEdit && setup ? <Button size="sm" icon={FilePlus2} onClick={openNew}>Crear presupuesto</Button> : undefined}
        />
      </div>
      {error ? (
        <p role="alert" className="m-5 text-sm text-danger">{error}</p>
      ) : !items ? (
        <p className="p-5 text-sm text-ink-3">Cargando presupuestos…</p>
      ) : !items.length ? (
        <div className="p-5"><EmptyState compact icon={FileText} title="Sin presupuestos" description={canEdit ? "Crea uno con las etapas del plan del paciente." : undefined} /></div>
      ) : (
        <ul className="mt-3 flex flex-col divide-y divide-line border-t border-line">
          {items.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-ink">N.º {b.number} · {b.title}</span>
                  <Badge tone={TONE[b.status]}>{b.statusLabel}</Badge>
                </div>
                <p className="text-xs text-ink-3">
                  {formatCLP(b.total)}
                  {b.discountTotal ? ` (con ${formatCLP(b.discountTotal)} de descuento)` : ""} · válido hasta el {day(b.validUntil)}
                  {b.sentAt ? ` · enviado el ${day(b.sentAt)}${b.sentVia.length ? ` por ${b.sentVia.map((v) => VIA[v] ?? v).join(", ")}` : ""}` : ""}
                </p>
                {b.status === "ACCEPTED" ? (
                  <p className="text-xs text-success">
                    Aceptado el {day(b.acceptedAt!)} desde {VIA[b.acceptedVia ?? ""] ?? "recepción"}
                    {b.acceptedTotal < b.total ? ` · ${b.items.filter((i) => i.accepted).length} de ${b.items.length} etapas (${formatCLP(b.acceptedTotal)})` : ""}
                    {b.items.some((i) => i.pending > 0) ? ` · por cobrar ${formatCLP(b.items.reduce((a, i) => a + i.pending, 0))}` : " · cobrado"}
                  </p>
                ) : b.status === "REJECTED" ? (
                  <p className="text-xs text-ink-3">Rechazado el {day(b.rejectedAt!)}{b.rejectReason ? `: ${b.rejectReason}` : ""}</p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="ghost" icon={FileText} onClick={() => setPdf(b)}>PDF</Button>
                {canEdit && b.status === "DRAFT" ? (
                  <>
                    <Button size="sm" variant="ghost" icon={Pencil} onClick={() => openEdit(b)}>Editar</Button>
                    <Button size="sm" variant="ghost" icon={Trash2} onClick={() => void discard(b)} aria-label={`Borrar el borrador N.º ${b.number}`} />
                  </>
                ) : null}
                {canEdit && (b.status === "DRAFT" || b.status === "SENT") ? (
                  <Button size="sm" variant={b.status === "DRAFT" ? "primary" : "secondary"} icon={Send} onClick={() => setSending(b)}>{b.status === "DRAFT" ? "Enviar" : "Reenviar"}</Button>
                ) : null}
                {canEdit && b.status === "SENT" ? <Button size="sm" variant="soft" icon={Check} onClick={() => setAnswering(b)}>Registrar respuesta</Button> : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      <SidePanel
        open={Boolean(draft)}
        onClose={() => setDraft(null)}
        width={760}
        title={draft?.id ? "Editar presupuesto" : "Crear presupuesto"}
        description="Precios del catálogo; puedes ajustar cantidades y precios. Queda como borrador hasta que lo envíes."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDraft(null)}>Cancelar</Button>
            <Button loading={saving} onClick={() => void save()}>Guardar borrador</Button>
          </>
        }
      >
        {draft ? (
          <div className="flex flex-col gap-4">
            {setup?.plans.length ? (
              <Field label="Plan del paciente" optional hint="Trae sus etapas con el precio del catálogo.">
                <Select value={draft.planId} onChange={pickPlan} placeholder="Sin plan" options={[{ value: "", label: "Sin plan" }, ...setup.plans.map((p) => ({ value: p.id, label: p.name }))]} />
              </Field>
            ) : null}
            <Field label="Nombre" optional>
              <Input value={draft.title} maxLength={120} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Por ejemplo, Rehabilitación de rodilla" />
            </Field>

            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-ink-2">Ítems por etapa</span>
              {draft.lines.length ? (
                <div className="flex flex-col gap-2">
                  {draft.lines.map((l, i) => (
                    <div key={l.key} className="grid grid-cols-[88px_1fr_64px_110px_32px] items-center gap-2">
                      <Input aria-label={`Etapa del ítem ${i + 1}`} value={l.stage} maxLength={60} onChange={(e) => setLine(l.key, { stage: e.target.value })} placeholder="Etapa" />
                      <Input aria-label={`Detalle del ítem ${i + 1}`} value={l.description} maxLength={200} onChange={(e) => setLine(l.key, { description: e.target.value })} />
                      <Input aria-label={`Cantidad del ítem ${i + 1}`} inputMode="numeric" value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value.replace(/[^0-9]/g, "") })} />
                      <Input aria-label={`Precio unitario del ítem ${i + 1}`} inputMode="numeric" value={l.unitPrice} onChange={(e) => setLine(l.key, { unitPrice: e.target.value.replace(/[^0-9]/g, "") })} />
                      <button type="button" className="rounded-lg p-1.5 text-ink-3 hover:bg-surface-2 hover:text-danger" aria-label={`Quitar el ítem ${i + 1}`} onClick={() => setDraft({ ...draft, lines: draft.lines.filter((x) => x.key !== l.key) })}>
                        <X className="h-4 w-4" aria-hidden />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-ink-3">Elige un plan o agrega tratamientos del catálogo.</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-[240px] flex-1">
                  <Select ariaLabel="Agregar un tratamiento" value="" onChange={addTreatment} placeholder="Agregar un tratamiento" options={(setup?.treatments ?? []).map((t) => ({ value: t.id, label: t.name, hint: formatCLP(t.price) }))} />
                </div>
                <Button size="sm" variant="ghost" icon={Plus} onClick={() => setDraft({ ...draft, lines: [...draft.lines, { key: seq++, treatmentId: null, stage: `Etapa ${draft.lines.length + 1}`, description: "", quantity: "1", unitPrice: "" }] })}>
                  Ítem libre
                </Button>
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" checked={draft.discountOn} onChange={(e) => setDraft({ ...draft, discountOn: e.target.checked })} className="h-4 w-4 accent-[var(--accent)]" />
              Aplicar un descuento
              {setup ? <span className="text-xs text-ink-3">(tope sin autorización: {setup.discountLimitPercent} %)</span> : null}
            </label>
            {draft.discountOn ? (
              <div className="grid grid-cols-[140px_120px_1fr] gap-2">
                <Select ariaLabel="Cómo es el descuento" value={draft.discount.kind} onChange={(v) => setDraft({ ...draft, discount: { ...draft.discount, kind: v as "PERCENT" | "AMOUNT" } })} options={[{ value: "PERCENT", label: "Porcentaje" }, { value: "AMOUNT", label: "Monto" }]} />
                <Input aria-label="Valor del descuento" inputMode="numeric" value={draft.discount.value} onChange={(e) => setDraft({ ...draft, discount: { ...draft.discount, value: e.target.value.replace(/[^0-9]/g, "") } })} placeholder={draft.discount.kind === "PERCENT" ? "%" : "$"} />
                <Input aria-label="Motivo del descuento" value={draft.discount.reason} maxLength={200} onChange={(e) => setDraft({ ...draft, discount: { ...draft.discount, reason: e.target.value } })} placeholder="Motivo (obligatorio)" />
              </div>
            ) : null}

            {totals ? (
              totals.ok ? (
                <div className="rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm">
                  <div className="flex justify-between text-ink-2"><span>Subtotal</span><span className="tabular-nums">{formatCLP(totals.subtotal)}</span></div>
                  {totals.discountTotal ? <div className="flex justify-between text-ink-2"><span>Descuento ({totals.discountPercent.toFixed(1)} %)</span><span className="tabular-nums">-{formatCLP(totals.discountTotal)}</span></div> : null}
                  <div className="mt-1 flex justify-between text-base font-semibold text-ink"><span>Total</span><span className="tabular-nums">{formatCLP(totals.total)}</span></div>
                </div>
              ) : (
                <p className="text-sm text-danger">{totals.error}</p>
              )
            ) : null}
            {overLimit || needAuth ? (
              <fieldset className="flex flex-col gap-2 rounded-xl border border-line bg-warning-soft p-4">
                <legend className="sr-only">Autorización del Administrador</legend>
                <b className="text-sm font-semibold text-ink">El descuento pasa el tope: lo autoriza un Administrador</b>
                <Input type="email" autoComplete="off" value={auth.email} onChange={(e) => { setNeedAuth(true); setAuth({ ...auth, email: e.target.value }); }} placeholder="Correo del Administrador" aria-label="Correo del Administrador" />
                <Input type="password" autoComplete="new-password" value={auth.password} onChange={(e) => { setNeedAuth(true); setAuth({ ...auth, password: e.target.value }); }} placeholder="Contraseña del Administrador" aria-label="Contraseña del Administrador" />
              </fieldset>
            ) : null}

            <Field label="Válido hasta">
              <DateField value={draft.validUntil} onChange={(v) => setDraft({ ...draft, validUntil: v })} allowClear={false} />
            </Field>
            <Field label="Condiciones de pago" optional>
              <Textarea rows={2} maxLength={600} value={draft.paymentTerms} onChange={(e) => setDraft({ ...draft, paymentTerms: e.target.value })} placeholder="Por ejemplo, 50 % al inicio y 50 % al terminar; hasta 3 cuotas con tarjeta." />
            </Field>
            <Field label="Observaciones" optional>
              <Textarea rows={2} maxLength={1000} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
            </Field>
            {formError ? <p role="alert" className="text-sm text-danger">{formError}</p> : null}
          </div>
        ) : null}
      </SidePanel>

      <SidePanel open={Boolean(pdf)} onClose={() => setPdf(null)} width={760} title={pdf ? `Presupuesto N.º ${pdf.number}` : "Presupuesto"} description={pdf?.status === "DRAFT" ? "Vista previa: se emite al enviarlo." : undefined}>
        {pdf ? <iframe src={`/api/budgets/${pdf.id}/file`} title={`Presupuesto N.º ${pdf.number}`} className="h-[70vh] w-full rounded-xl border border-line bg-white" /> : null}
      </SidePanel>

      <SendPanel budget={sending} onClose={() => setSending(null)} onSent={() => void load()} />
      <AnswerPanel budget={answering} onClose={() => setAnswering(null)} onDone={() => void load()} />
    </Card>
  );
}

function SendPanel({ budget, onClose, onSent }: { budget: Budget | null; onClose: () => void; onSent: () => void }) {
  const toast = useToast();
  const [via, setVia] = useState<string[]>(["email", "portal"]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ url: string; sent: string[]; errors: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (budget) {
      setResult(null);
      setError(null);
    }
  }, [budget]);

  const send = async () => {
    if (!budget) return;
    setBusy(true);
    setError(null);
    const r = await call<{ url: string; sent: string[]; errors: string[] }>(`/api/budgets/${budget.id}/send`, { method: "POST", json: { via } });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setResult(r.data);
    onSent();
  };

  const copy = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(result.url).catch(() => null);
    toast({ tone: "success", message: "Enlace copiado." });
  };

  const options = [
    { id: "email", label: "Correo con el PDF adjunto y el enlace para aceptarlo" },
    { id: "whatsapp", label: "WhatsApp con el enlace (necesita la plantilla aprobada por Meta)" },
    { id: "portal", label: "Portal del paciente (lo ve y lo acepta ahí)" },
  ];

  return (
    <SidePanel
      open={Boolean(budget)}
      onClose={onClose}
      title={budget ? `${budget.status === "DRAFT" ? "Enviar" : "Reenviar"} presupuesto N.º ${budget.number}` : "Enviar presupuesto"}
      description="Al enviarlo, el PDF queda en Documentos y los precios ya no cambian. Reenviar crea un enlace nuevo."
      footer={
        result ? (
          <Button onClick={onClose}>Listo</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button loading={busy} icon={Send} onClick={() => void send()}>Enviar</Button>
          </>
        )
      }
    >
      {result ? (
        <div className="flex flex-col gap-3 text-sm">
          <p className="text-ink">{result.sent.length ? `Enviado por ${result.sent.map((v) => VIA[v] ?? v).join(", ")}.` : "No salió por ningún canal: copia el enlace y envíalo tú."}</p>
          {result.errors.map((e) => (
            <p key={e} className="text-danger">{e}</p>
          ))}
          <div className="flex items-center gap-2">
            <Input readOnly value={result.url} aria-label="Enlace para aceptar el presupuesto" />
            <Button size="sm" variant="secondary" icon={Copy} onClick={() => void copy()}>Copiar</Button>
          </div>
          <p className="text-xs text-ink-3">El paciente confirma su fecha de nacimiento (o RUT) antes de verlo.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {options.map((o) => (
            <label key={o.id} className="flex items-start gap-2 text-sm text-ink">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--accent)]" checked={via.includes(o.id)} onChange={(e) => setVia(e.target.checked ? [...via, o.id] : via.filter((v) => v !== o.id))} />
              {o.label}
            </label>
          ))}
          {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        </div>
      )}
    </SidePanel>
  );
}

function AnswerPanel({ budget, onClose, onDone }: { budget: Budget | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [mode, setMode] = useState<"accept" | "reject">("accept");
  const [picked, setPicked] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (budget) {
      setMode("accept");
      setPicked(budget.items.map((i) => i.id));
      setReason("");
      setError(null);
    }
  }, [budget]);

  const total = budget ? budget.items.filter((i) => picked.includes(i.id)).reduce((a, i) => a + i.total, 0) : 0;

  const submit = async () => {
    if (!budget) return;
    if (mode === "accept" && !picked.length) return setError("Elige al menos una etapa.");
    setBusy(true);
    const r = await call(`/api/budgets/${budget.id}/respond`, { method: "POST", json: { action: mode, itemIds: mode === "accept" ? picked : null, reason: mode === "reject" ? reason : null } });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    toast({ tone: "success", message: mode === "accept" ? "Aceptación registrada: las etapas quedaron en el plan." : "Rechazo registrado." });
    onDone();
    onClose();
  };

  return (
    <SidePanel
      open={Boolean(budget)}
      onClose={onClose}
      title={budget ? `Respuesta al presupuesto N.º ${budget.number}` : "Respuesta"}
      description="Para cuando el paciente responde en persona o por teléfono. Queda quién lo registró y cuándo."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button loading={busy} variant={mode === "reject" ? "danger" : "primary"} onClick={() => void submit()}>{mode === "accept" ? `Aceptar ${formatCLP(total)}` : "Registrar rechazo"}</Button>
        </>
      }
    >
      {budget ? (
        <div className="flex flex-col gap-3 text-sm">
          <div className="flex gap-2">
            <Button size="sm" variant={mode === "accept" ? "primary" : "ghost"} onClick={() => setMode("accept")}>Acepta</Button>
            <Button size="sm" variant={mode === "reject" ? "danger" : "ghost"} onClick={() => setMode("reject")}>Rechaza</Button>
          </div>
          {mode === "accept" ? (
            <ul className="flex flex-col gap-2">
              {budget.items.map((i) => (
                <li key={i.id}>
                  <label className="flex items-start gap-2 text-ink">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--accent)]" checked={picked.includes(i.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, i.id] : picked.filter((x) => x !== i.id))} />
                    <span className="flex-1">{i.stage ? `${i.stage} · ` : ""}{i.description}{i.quantity > 1 ? ` × ${i.quantity}` : ""}</span>
                    <span className="tabular-nums">{formatCLP(i.total)}</span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <Field label="Motivo" optional>
              <Textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          )}
          {error ? <p role="alert" className="text-danger">{error}</p> : null}
        </div>
      ) : null}
    </SidePanel>
  );
}
