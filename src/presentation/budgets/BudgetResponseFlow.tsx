"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, FileText, ShieldCheck, XCircle } from "lucide-react";

export type BudgetPublicInfo = { clinicName: string; clinicLogo: string | null; number: number; verifyWith: "birthDate" | "run" };

export type PatientBudget = {
  id: string;
  number: number;
  title: string;
  clinicName: string;
  status: "DRAFT" | "SENT" | "ACCEPTED" | "REJECTED" | "EXPIRED";
  statusLabel: string;
  subtotal: number;
  discountTotal: number;
  total: number;
  acceptedTotal: number;
  validUntil: string;
  paymentTerms: string | null;
  notes: string | null;
  acceptedAt: string | null;
  rejectedAt: string | null;
  documentId: string | null;
  items: Array<{ id: string; stage: string | null; description: string; quantity: number; unitPrice: number; discountAmount: number; total: number; accepted: boolean }>;
};

const clp = (n: number) => `$${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
const day = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "long" }).format(new Date(iso));
const inputClass = "w-full rounded-xl border border-line bg-surface px-3.5 py-3 text-[16px] text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/20";

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo continuar. Inténtalo de nuevo.");
  return json;
}

/**
 * GC08 · Detalle del presupuesto y respuesta del paciente: elige las etapas que acepta (o lo rechaza), escribe su nombre
 * y confirma. Lo usan la página del enlace y el portal; `submit` hace el envío propio de cada uno.
 */
export function BudgetDetail({ budget, submit, pdf }: { budget: PatientBudget; submit: (body: { action: "accept" | "reject"; itemIds: string[]; name: string; reason: string }) => Promise<void>; pdf?: () => Promise<void> }) {
  const open = budget.status === "SENT";
  const [picked, setPicked] = useState<string[]>(budget.items.map((i) => i.id));
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"accept" | "reject">("accept");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<"accept" | "reject" | null>(null);
  const total = budget.items.filter((i) => picked.includes(i.id)).reduce((a, i) => a + i.total, 0);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === "accept" && !picked.length) return setError("Elige al menos una etapa.");
    if (name.trim().length < 3) return setError("Escribe tu nombre completo.");
    setBusy(true);
    setError(null);
    try {
      await submit({ action: mode, itemIds: picked, name: name.trim(), reason: reason.trim() });
      setDone(mode);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar tu respuesta.");
    } finally {
      setBusy(false);
    }
  };

  if (done)
    return (
      <div className="flex flex-col items-center gap-3 py-6 text-center">
        {done === "accept" ? <CheckCircle2 className="h-12 w-12 text-success" aria-hidden /> : <XCircle className="h-12 w-12 text-ink-3" aria-hidden />}
        <p className="text-lg font-semibold text-ink">{done === "accept" ? "Presupuesto aceptado" : "Respuesta enviada"}</p>
        <p className="text-[15px] text-ink-2">{done === "accept" ? `Gracias. ${budget.clinicName} te contactará para agendar.` : `Gracias por avisarnos. ${budget.clinicName} ya tiene tu respuesta.`}</p>
      </div>
    );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ink-3">Válido hasta el {day(budget.validUntil)}</p>
        {pdf ? (
          <button type="button" onClick={() => void pdf()} className="inline-flex items-center gap-1.5 text-sm font-medium text-accent-strong hover:underline">
            <FileText className="h-4 w-4" aria-hidden /> Ver PDF
          </button>
        ) : null}
      </div>
      <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line">
        {budget.items.map((i) => (
          <li key={i.id} className="flex items-start gap-3 px-4 py-3">
            {open && mode === "accept" ? (
              <input
                type="checkbox"
                aria-label={`Aceptar ${i.description}`}
                checked={picked.includes(i.id)}
                onChange={(e) => setPicked(e.target.checked ? [...picked, i.id] : picked.filter((x) => x !== i.id))}
                className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent)]"
              />
            ) : null}
            <div className="min-w-0 flex-1">
              {i.stage ? <p className="text-xs font-medium text-ink-3">{i.stage}</p> : null}
              <p className="text-[15px] text-ink">
                {i.description}
                {i.quantity > 1 ? ` × ${i.quantity}` : ""}
              </p>
              {i.discountAmount ? <p className="text-xs text-ink-3">Incluye {clp(i.discountAmount)} de descuento</p> : null}
            </div>
            <span className="shrink-0 text-[15px] font-medium tabular-nums text-ink">{clp(i.total)}</span>
          </li>
        ))}
      </ul>
      <div className="rounded-2xl bg-surface-2 px-4 py-3 text-[15px]">
        {budget.discountTotal ? (
          <>
            <div className="flex justify-between text-ink-2"><span>Subtotal</span><span className="tabular-nums">{clp(budget.subtotal)}</span></div>
            <div className="flex justify-between text-ink-2"><span>Descuentos</span><span className="tabular-nums">-{clp(budget.discountTotal)}</span></div>
          </>
        ) : null}
        <div className="flex justify-between font-semibold text-ink"><span>Total</span><span className="tabular-nums">{clp(budget.total)}</span></div>
      </div>
      {budget.paymentTerms ? <p className="text-sm text-ink-2"><b className="font-semibold">Condiciones de pago:</b> {budget.paymentTerms}</p> : null}
      {budget.notes ? <p className="text-sm text-ink-2">{budget.notes}</p> : null}

      {open ? (
        <form onSubmit={send} className="flex flex-col gap-4 border-t border-line pt-4">
          <div className="flex gap-2" role="radiogroup" aria-label="Tu respuesta">
            {(["accept", "reject"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                onClick={() => setMode(m)}
                className={`flex-1 rounded-full border px-4 py-2.5 text-[15px] font-medium transition ${mode === m ? "border-accent bg-accent text-on-accent" : "border-line text-ink-2 hover:bg-surface-2"}`}
              >
                {m === "accept" ? "Acepto" : "No por ahora"}
              </button>
            ))}
          </div>
          {mode === "reject" ? (
            <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-2">
              ¿Quieres contarnos por qué? (opcional)
              <textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} />
            </label>
          ) : picked.length < budget.items.length ? (
            <p className="text-sm text-ink-2">Aceptas solo las etapas marcadas: {clp(total)}.</p>
          ) : null}
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-2">
            Tu nombre completo
            <input type="text" required minLength={3} maxLength={120} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
          </label>
          {error ? <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p> : null}
          <button type="submit" disabled={busy} className="rounded-full bg-accent px-5 py-3 text-[15px] font-semibold text-on-accent transition hover:bg-accent-strong disabled:opacity-50">
            {busy ? "Guardando…" : mode === "accept" ? `Aceptar ${clp(total)}` : "Enviar respuesta"}
          </button>
          <p className="text-xs text-ink-3">Queda registrada la fecha y hora de tu respuesta.</p>
        </form>
      ) : (
        <p className="rounded-xl border border-line px-4 py-3 text-sm text-ink-2">
          {budget.status === "ACCEPTED" && budget.acceptedAt
            ? `Aceptado el ${day(budget.acceptedAt)} por ${clp(budget.acceptedTotal)}.`
            : budget.status === "REJECTED"
              ? "Ya respondiste este presupuesto."
              : budget.status === "EXPIRED"
                ? "Este presupuesto venció. Pide uno nuevo a la clínica."
                : budget.statusLabel}
        </p>
      )}
    </div>
  );
}

/** Página del enlace: primero confirma la identidad (fecha de nacimiento o RUT) y después muestra el presupuesto. */
export default function BudgetResponseFlow({ token, info }: { token: string; info: BudgetPublicInfo }) {
  const [answer, setAnswer] = useState("");
  const [budget, setBudget] = useState<PatientBudget | null>(null);
  const [firstName, setFirstName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const base = `/api/public/budgets/${encodeURIComponent(token)}`;

  useEffect(() => () => {
    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
  }, [pdfUrl]);

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const json = await post(`${base}/verify`, { answer });
      setBudget(json.budget);
      setFirstName(json.patientFirstName);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo verificar.");
    } finally {
      setBusy(false);
    }
  };

  const openPdf = async () => {
    const res = await fetch(`${base}/file`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answer }) });
    if (!res.ok) return setError("No se pudo abrir el PDF.");
    setPdfUrl(URL.createObjectURL(await res.blob()));
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        {info.clinicLogo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={info.clinicLogo} alt="" className="h-10 w-auto max-w-[120px] object-contain" />
        ) : null}
        <div>
          <p className="text-sm text-ink-3">{info.clinicName}</p>
          <h1 className="text-xl font-semibold text-ink">Presupuesto N.º {info.number}</h1>
        </div>
      </header>

      {!budget ? (
        <form onSubmit={verify} className="flex flex-col gap-4">
          {error ? <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p> : null}
          <p className="flex items-start gap-2 text-[15px] text-ink-2">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-accent-strong" aria-hidden />
            Para proteger tus datos, primero confirma que eres tú (o que respondes por el paciente).
          </p>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-2">
            {info.verifyWith === "birthDate" ? "Fecha de nacimiento del paciente" : "RUT del paciente"}
            {info.verifyWith === "birthDate" ? (
              <input type="date" required value={answer} onChange={(e) => setAnswer(e.target.value)} className={inputClass} />
            ) : (
              <input type="text" required autoComplete="off" placeholder="12.345.678-5" value={answer} onChange={(e) => setAnswer(e.target.value)} className={inputClass} />
            )}
          </label>
          <button type="submit" disabled={busy || !answer} className="rounded-full bg-accent px-5 py-3 text-[15px] font-semibold text-on-accent transition hover:bg-accent-strong disabled:opacity-50">
            {busy ? "Revisando…" : "Continuar"}
          </button>
        </form>
      ) : pdfUrl ? (
        <div className="flex flex-col gap-3">
          <button type="button" onClick={() => setPdfUrl(null)} className="self-start text-sm font-medium text-accent-strong hover:underline">
            ← Volver al presupuesto
          </button>
          <iframe src={pdfUrl} title={`Presupuesto N.º ${info.number}`} className="h-[75vh] w-full rounded-2xl border border-line bg-white" />
        </div>
      ) : (
        <>
          <p className="text-[15px] text-ink-2">Hola {firstName}. Revisa el detalle; puedes aceptarlo completo o solo algunas etapas.</p>
          <BudgetDetail
            budget={budget}
            pdf={budget.documentId ? openPdf : undefined}
            submit={async (body) => {
              await post(`${base}/respond`, { ...body, answer });
            }}
          />
        </>
      )}
    </div>
  );
}
