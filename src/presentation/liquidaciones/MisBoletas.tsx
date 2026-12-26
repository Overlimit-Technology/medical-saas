"use client";

import { chileDateString } from "@/lib/chileTime";
import { DateField } from "@/presentation/ui/DateField";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Check, Copy, ExternalLink, FileText, RefreshCw, ShieldCheck } from "lucide-react";
import { formatCurrency } from "@/presentation/dashboard/shared";
import { Select } from "@/presentation/ui";
import { monthOptions } from "./months";
import type { ProfessionalInvoiceView } from "@/server/professional-payouts/ProfessionalInvoicesService";

// Guia oficial del SII para emitir una boleta de honorarios electronica.
const SII_GUIDE_URL = "https://www.sii.cl/como_se_hace_para/boletas/guia_emitir_bhe.htm";

const STATUS_LABEL: Record<ProfessionalInvoiceView["status"], string> = {
  PENDING: "Pendiente de emitir",
  ISSUED: "Emitida",
  PAID: "Pagada",
  CANCELLED: "Anulada",
};

function getCurrentMonthValue(date = new Date()) {
  return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, "0")}`;
}

function formatPercent(value: number) {
  return `${value.toFixed(2).replace(/\.?0+$/, "")}%`;
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      disabled={!value}
      aria-label={`Copiar ${label}`}
      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-[12px] font-medium text-ink-2 transition hover:border-accent hover:text-accent-strong disabled:cursor-not-allowed disabled:opacity-50"
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Copiado" : "Copiar"}
    </button>
  );
}

function Field({ label, value, copyValue }: { label: string; value: string; copyValue?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5">
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-3">
          {label}
        </p>
        <p className="mt-1 break-words text-[14px] font-medium text-ink">
          {value || "Sin definir"}
        </p>
      </div>
      <CopyButton value={copyValue ?? value} label={label} />
    </div>
  );
}

function InvoiceCard({
  invoice,
  onChanged,
}: {
  invoice: ProfessionalInvoiceView;
  onChanged: () => void;
}) {
  const [invoiceNumber, setInvoiceNumber] = useState(invoice.invoiceNumber ?? "");
  const [delegationDate, setDelegationDate] = useState(invoice.delegationUntil?.slice(0, 10) ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const closed = invoice.status === "PAID" || invoice.status === "CANCELLED";
  const today = chileDateString(new Date());

  const send = async (url: string, body: unknown, okMessage: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(url, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error ?? "No se pudo guardar.");
      setMessage(okMessage);
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="overflow-hidden rounded-[22px] border border-line bg-surface shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold text-ink">Boleta de {invoice.monthLabel}</h2>
          <p className="mt-0.5 text-[12px] text-ink-2">
            {invoice.sessionCount} atenciones liquidadas
            {invoice.approved ? (
              <>
                {" · "}
                <a href={`/mis-boletas/${invoice.id}/liquidacion`} className="font-semibold text-accent-strong underline">
                  Ver liquidación
                </a>
              </>
            ) : null}
          </p>
        </div>
        <span className="rounded-full bg-accent-soft px-3 py-1 text-[12px] font-semibold text-accent-strong">
          {STATUS_LABEL[invoice.status]}
          {invoice.invoiceNumber ? ` · N° ${invoice.invoiceNumber}` : ""}
        </span>
      </div>

      <div className="grid gap-5 px-5 py-4 lg:grid-cols-2">
        <div className="flex flex-col gap-2.5">
          <p className="text-[12px] font-semibold text-ink-2">
            Paso 1. Copia estos datos en el formulario del SII
          </p>
          {!invoice.receiver.complete ? (
            <p className="rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-[12px] text-warning">
              La clínica aún no configura su razón social y RUT. Pídeselos a un administrador.
            </p>
          ) : null}
          <Field label="Razón social del receptor" value={invoice.receiver.legalName} />
          <Field label="RUT del receptor" value={invoice.receiver.taxId} />
          <Field label="Descripción del servicio" value={invoice.concept} />
          <Field
            label="Monto bruto de la boleta"
            value={formatCurrency(invoice.baseAmount)}
            copyValue={String(Math.round(invoice.baseAmount))}
          />
        </div>

        <div className="flex flex-col gap-2.5">
          <p className="text-[12px] font-semibold text-ink-2">Lo que vas a recibir</p>
          <div className="zs-glass-inner rounded-[16px] px-3.5 py-3 text-[13px] text-ink">
            <div className="flex justify-between py-0.5">
              <span>Monto bruto de la boleta</span>
              <strong>{formatCurrency(invoice.baseAmount)}</strong>
            </div>
            <div className="flex justify-between py-0.5">
              <span>Retención SII ({formatPercent(invoice.siiPercentage)})</span>
              <strong>- {formatCurrency(invoice.siiRetentionAmount)}</strong>
            </div>
            <div className="mt-1 flex justify-between border-t border-line pt-2 text-[14px] text-accent-strong">
              <span>Liquido a recibir</span>
              <strong>{formatCurrency(invoice.netAmount)}</strong>
            </div>
          </div>
          {!invoice.rateMatchesLegal && invoice.legalRatePercent !== null ? (
            <p className="rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-[12px] text-warning">
              El SII retiene {formatPercent(invoice.legalRatePercent)} en este año y la clínica tiene
              configurado {formatPercent(invoice.siiPercentage)}. El liquido real puede diferir.
            </p>
          ) : null}

          <p className="mt-1 text-[12px] font-semibold text-ink-2">
            Paso 2. Emite la boleta en el SII
          </p>
          <a
            href={SII_GUIDE_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-[13px] font-semibold text-on-accent transition hover:bg-accent"
          >
            <ExternalLink className="h-4 w-4" />
            Abrir guia del SII para emitir
          </a>

          <p className="mt-1 text-[12px] font-semibold text-ink-2">
            Paso 3. Registra el número de tu boleta
          </p>
          <div className="flex gap-2">
            <input
              id={`invoice-number-${invoice.id}`}
              inputMode="numeric"
              value={invoiceNumber}
              onChange={(event) => setInvoiceNumber(event.target.value.replace(/\D/g, "").slice(0, 10))}
              placeholder="N° de boleta"
              disabled={closed || busy}
              className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3.5 text-[14px] text-ink outline-none transition focus:border-accent focus:ring-2 focus:ring-accent disabled:bg-surface-2"
            />
            <button
              type="button"
              disabled={closed || busy || !invoiceNumber}
              onClick={() =>
                void send(
                  `/api/professional-payouts/invoices/${invoice.id}`,
                  { action: "issue", invoiceNumber },
                  "Boleta registrada."
                )
              }
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-accent px-4 text-[13px] font-semibold text-accent-strong transition hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FileText className="h-4 w-4" />
              Ya la emiti
            </button>
          </div>
          {message ? <p className="text-[12px] text-ink-2">{message}</p> : null}
        </div>
      </div>

      <div className="border-t border-line bg-surface-2 px-5 py-4">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" />
            <p className="text-[12px] text-ink-2">
              Si prefieres que la clínica emita tu boleta, autoriza a un usuario de la clínica en
              la Oficina Virtual del SII (dura hasta un año) y registra aquí la fecha de término.
              {invoice.delegationActive && invoice.delegationUntil
                ? ` Autorización vigente hasta ${new Date(invoice.delegationUntil).toLocaleDateString("es-CL")}.`
                : ""}
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <DateField id={`delegation-${invoice.id}`} min={today} value={delegationDate} onChange={setDelegationDate} allowClear={false} className="w-44" />
            <button
              type="button"
              disabled={busy || !delegationDate}
              onClick={() =>
                void send(
                  "/api/professional-payouts/delegation",
                  { until: delegationDate },
                  "Autorización registrada."
                )
              }
              className="h-9 rounded-xl border border-line bg-surface px-3 text-[12px] font-medium text-ink transition hover:border-line disabled:opacity-50"
            >
              Guardar
            </button>
            {invoice.delegationActive ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setDelegationDate("");
                  void send("/api/professional-payouts/delegation", { until: null }, "Autorización retirada.");
                }}
                className="h-9 rounded-xl border border-line bg-surface px-3 text-[12px] font-medium text-ink transition hover:border-line disabled:opacity-50"
              >
                Quitar
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}

/** `embedded`: dentro de Mi cuenta, que ya tiene su título. */
export default function MisBoletas({ embedded = false }: { embedded?: boolean }) {
  const searchParams = useSearchParams();
  const initialMonth = searchParams.get("month");
  const [month, setMonth] = useState(
    initialMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(initialMonth) ? initialMonth : getCurrentMonthValue()
  );
  const [invoices, setInvoices] = useState<ProfessionalInvoiceView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (targetMonth: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/professional-payouts/invoices?month=${targetMonth}`, {
        credentials: "include",
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error ?? "No se pudieron cargar las boletas.");
      setInvoices(json.data.invoices as ProfessionalInvoiceView[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar las boletas.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(month);
  }, [load, month]);

  return (
    <div className={embedded ? "flex flex-col gap-3" : "mx-auto flex max-w-[1100px] flex-col gap-3"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {embedded ? (
          <p className="max-w-[640px] text-[15px] leading-relaxed text-ink-2">Copia los datos, emite la boleta en el SII y registra su número.</p>
        ) : (
          <div>
            <h1 className="font-display text-[40px] font-bold leading-[1.12] tracking-[-1.5px] text-ink max-sm:text-[30px] max-sm:tracking-[-1px]">Mis boletas</h1>
            <p className="mt-3 max-w-[640px] font-display text-[17px] font-medium leading-relaxed text-slate-600 max-sm:text-[15.5px]">
              Copia los datos, emite la boleta en el SII y registra su número.
            </p>
          </div>
        )}
        <div className="flex items-center gap-2">
          <Select size="sm" wrapperClassName="w-48" ariaLabel="Mes" value={month} onChange={setMonth} options={monthOptions()} />
          <button
            type="button"
            onClick={() => void load(month)}
            disabled={loading}
            aria-label="Actualizar"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-surface text-ink-2 hover:border-line disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {error ? (
        <p className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-[13px] text-danger">
          {error}
        </p>
      ) : null}

      {!loading && !error && invoices.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line bg-surface px-4 py-6 text-center text-[13px] text-ink-2">
          No tienes una boleta pendiente para este mes. Aparecerá cuando la clínica cierre el mes.
        </p>
      ) : null}

      {invoices.map((invoice) => (
        <InvoiceCard key={invoice.id} invoice={invoice} onChanged={() => void load(month)} />
      ))}
    </div>
  );
}
