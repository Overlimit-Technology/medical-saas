"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, FileText, Plus, RotateCcw, X } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  Field,
  Input,
  KpiCard,
  Select,
  SidePanel,
  Skeleton,
  formatCLP,
  useConfirm,
  useToast,
  type BadgeTone,
} from "@/presentation/ui";
import { ADJUSTMENT_KIND_LABEL, type AdjustmentKind, type AdjustmentMode, type Liquidation } from "@/lib/professional-payouts/liquidation";

type Row = {
  doctorId: string;
  name: string;
  specialty: string;
  former: boolean;
  sessionCount: number;
  liquidation: Liquidation;
  frozen: Liquidation | null;
  approved: boolean;
  adjustments: Array<{ id: string; kind: AdjustmentKind; mode: AdjustmentMode; value: number; amount: number; reason: string }>;
  invoice: { id: string; status: string; invoiceNumber: string | null } | null;
};
type Payroll = {
  rows: Row[];
  totals: { professionals: number; gross: number; invoice: number; sii: number; advances: number; payable: number; approved: number };
};

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  draft: { label: "En revisión", tone: "neutral" },
  approved: { label: "Aprobada", tone: "accent" },
  ISSUED: { label: "Boleta emitida", tone: "warning" },
  PAID: { label: "Pagada", tone: "success" },
  CANCELLED: { label: "Boleta anulada", tone: "danger" },
};
const statusOf = (r: Row) => (r.invoice && r.invoice.status !== "PENDING" ? r.invoice.status : r.approved ? "approved" : "draft");

const emptyForm = { kind: "BONUS" as AdjustmentKind, mode: "AMOUNT" as AdjustmentMode, value: "", reason: "" };

/**
 * GC03 · Revisar → ajustar → aprobar: la liquidación de cada profesional con sus comisiones, bonos, descuentos y
 * anticipos. Aprobar congela los montos en su boleta; desde ahí sale la liquidación en PDF.
 */
export default function PayrollReview({ month, monthLabel, onChange }: { month: string; monthLabel: string; onChange?: (payable: number) => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState<Payroll | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/payroll?month=${month}`, { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo calcular la liquidación.");
      setData(json.data);
      onChange?.(json.data.totals.payable);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo calcular la liquidación.");
    }
  }, [month, onChange]);

  useEffect(() => {
    void load();
  }, [load]);

  const row = data?.rows.find((r) => r.doctorId === openId) ?? null;
  const shown = (r: Row) => r.frozen ?? r.liquidation;

  const post = async (url: string, body: unknown, method = "POST") => {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo guardar.");
    return json;
  };

  const addAdjustment = async () => {
    if (!row) return;
    const raw = Number(form.value.replace(",", "."));
    const value = form.mode === "PERCENT" ? Math.round(raw * 100) : Math.round(raw);
    if (!Number.isFinite(raw) || value <= 0) return setFormError("Escribe un monto mayor que cero.");
    if (!form.reason.trim()) return setFormError("Escribe el motivo.");
    setBusy(true);
    setFormError(null);
    try {
      await post("/api/payroll/adjustments", { doctorId: row.doctorId, month, kind: form.kind, mode: form.mode, value, reason: form.reason.trim() });
      setForm(emptyForm);
      toast({ tone: "success", message: `${ADJUSTMENT_KIND_LABEL[form.kind]} agregado.` });
      await load();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  };

  const voidAdjustment = async (id: string, label: string) => {
    if (!(await confirm({ title: `¿Anular ${label.toLowerCase()}?`, message: "Queda en el historial como anulado.", confirmLabel: "Anular", tone: "danger" })))
      return;
    try {
      await post(`/api/payroll/adjustments/${id}`, null, "DELETE");
      await load();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo anular." });
    }
  };

  const setApproval = async (r: Row, action: "approve" | "reopen") => {
    const l = shown(r);
    const ok =
      action === "approve"
        ? await confirm({
            title: `¿Aprobar la liquidación de ${r.name}?`,
            message: `Boleta de ${formatCLP(l.invoiceAmount)} y ${formatCLP(l.payableAmount)} a pagar. Los montos quedan congelados hasta que la reabras.`,
            confirmLabel: "Aprobar",
          })
        : await confirm({
            title: `¿Reabrir la liquidación de ${r.name}?`,
            message: "Vuelve a calcularse con los datos de hoy y se puede ajustar.",
            confirmLabel: "Reabrir",
          });
    if (!ok) return;
    setBusy(true);
    try {
      await post("/api/payroll/approval", { month, doctorId: r.doctorId, action });
      toast({ tone: "success", message: action === "approve" ? "Liquidación aprobada." : "Liquidación reabierta." });
      await load();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo actualizar." });
    } finally {
      setBusy(false);
    }
  };

  if (error)
    return (
      <Card>
        <ErrorState title="No pudimos calcular las liquidaciones" description={error} onRetry={() => void load()} />
      </Card>
    );
  if (!data) return <Skeleton className="h-80 rounded-2xl" />;

  const rows = data.rows.filter((r) => shown(r).invoiceAmount > 0 || shown(r).advanceAmount > 0 || r.adjustments.length > 0 || r.approved);
  const others = data.rows.filter((r) => !rows.includes(r));

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Cobrado" value={data.totals.gross} format={formatCLP} />
        <KpiCard label="Boletas" value={data.totals.invoice} format={formatCLP} />
        <KpiCard label="Anticipos" value={data.totals.advances} format={formatCLP} />
        <KpiCard highlight label="A pagar" value={data.totals.payable} format={formatCLP} />
      </div>
      <Card padded={false} className="overflow-hidden">
        <div className="px-5 pt-5">
          <CardHeader
            title={`Liquidaciones de ${monthLabel}`}
            description={`${data.totals.approved} de ${rows.length} aprobadas. Toca «Ajustar» para revisar el detalle, agregar bonos, descuentos o anticipos y aprobar.`}
          />
        </div>
        {rows.length === 0 ? (
          <EmptyState compact title="No hay nada que liquidar este mes" />
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <caption className="sr-only">Liquidación por profesional</caption>
              <thead className="bg-surface-2/80 text-left text-xs uppercase tracking-wide text-ink-3">
                <tr>
                  <th className="px-5 py-2.5 font-semibold">Profesional</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Base</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Bonos − desc.</th>
                  <th className="px-3 py-2.5 text-right font-semibold">SII</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Anticipos</th>
                  <th className="px-3 py-2.5 text-right font-semibold">A pagar</th>
                  <th className="px-3 py-2.5 font-semibold">Estado</th>
                  <th className="px-5 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => {
                  const l = shown(r);
                  const st = STATUS[statusOf(r)];
                  return (
                    <tr key={r.doctorId}>
                      <td className="px-5 py-3">
                        <span className="font-medium text-ink">{r.name}</span>
                        {r.former ? <span className="block text-xs text-warning">Ya no está en el equipo: mándale su liquidación aparte.</span> : null}
                        <span className="block text-xs text-ink-3">
                          {r.sessionCount} atenciones · {l.payMode === "COMMISSION" ? "por comisiones" : "cobrado − clínica"}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-ink-2">{formatCLP(l.commissionAmount)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-ink-2">{formatCLP(l.bonusAmount - l.deductionAmount)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-ink-2">−{formatCLP(l.siiRetentionAmount)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-ink-2">{l.advanceAmount ? `−${formatCLP(l.advanceAmount)}` : "—"}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-ink">{formatCLP(l.payableAmount)}</td>
                      <td className="px-3 py-3">
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Button size="sm" variant="ghost" onClick={() => (setOpenId(r.doctorId), setForm(emptyForm), setFormError(null))}>
                          {r.approved ? "Ver" : "Ajustar"}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {others.length ? (
          <p className="border-t border-line px-5 py-3 text-[12.5px] text-ink-3">
            Sin montos este mes: {others.map((r) => r.name).join(", ")}. Puedes agregarles un bono o anticipo desde{" "}
            <button type="button" className="font-semibold underline" onClick={() => setOpenId(others[0].doctorId)}>
              su liquidación
            </button>
            .
          </p>
        ) : null}
      </Card>

      <SidePanel
        open={Boolean(row)}
        onClose={() => setOpenId(null)}
        title={row ? `Liquidación de ${row.name}` : "Liquidación"}
        footer={
          row ? (
            <>
              {row.approved && row.invoice ? (
                <a
                  href={`/liquidaciones/${row.invoice.id}/imprimir`}
                  className="inline-flex h-10 items-center gap-2 rounded-full border border-line px-4 text-[13px] font-medium text-ink hover:border-accent"
                >
                  <FileText className="h-4 w-4" />
                  Liquidación (PDF)
                </a>
              ) : null}
              {row.approved ? (
                <Button
                  variant="ghost"
                  icon={RotateCcw}
                  loading={busy}
                  disabled={Boolean(row.invoice && row.invoice.status !== "PENDING")}
                  onClick={() => void setApproval(row, "reopen")}
                >
                  Reabrir
                </Button>
              ) : (
                <Button icon={CheckCircle2} loading={busy} onClick={() => void setApproval(row, "approve")}>
                  Aprobar
                </Button>
              )}
            </>
          ) : null
        }
      >
        {row ? (
          <div className="flex flex-col gap-5">
            <dl className="grid gap-1.5 text-sm">
              {(() => {
                const l = shown(row);
                const line = (label: string, v: number, opts: { strong?: boolean; minus?: boolean } = {}) => (
                  <div key={label} className={`flex justify-between gap-3 ${opts.strong ? "font-semibold text-ink" : "text-ink-2"}`}>
                    <dt>{label}</dt>
                    <dd className="tabular-nums">
                      {opts.minus && v ? "−" : ""}
                      {formatCLP(v)}
                    </dd>
                  </div>
                );
                return [
                  line(`Cobrado (${row.sessionCount} atenciones)`, l.grossAmount),
                  line(l.payMode === "COMMISSION" ? "Parte de la clínica" : "Retención de la clínica", l.clinicRetentionAmount, { minus: true }),
                  line(l.payMode === "COMMISSION" ? "Comisiones" : "Honorarios base", l.commissionAmount, { strong: true }),
                  line("Bonos", l.bonusAmount),
                  line("Descuentos", l.deductionAmount, { minus: true }),
                  line("Boleta de honorarios", l.invoiceAmount, { strong: true }),
                  line("Retención SII", l.siiRetentionAmount, { minus: true }),
                  line("Anticipos", l.advanceAmount, { minus: true }),
                  line("A pagar", l.payableAmount, { strong: true }),
                ];
              })()}
            </dl>
            {row.approved ? (
              <p className="rounded-xl bg-surface-2 px-3.5 py-2.5 text-[12.5px] text-ink-2">
                Aprobada: los montos están congelados. Para cambiarlos, reábrela (solo mientras la boleta no esté emitida). El pago se marca en «Boletas de
                honorarios» una vez emitida la boleta.
              </p>
            ) : null}

            <div>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">Ajustes del mes</h3>
              {row.adjustments.length === 0 ? (
                <p className="text-sm text-ink-2">Sin bonos, descuentos ni anticipos.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {row.adjustments.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2 text-sm">
                      <span className="min-w-0">
                        <span className="block font-medium text-ink">
                          {ADJUSTMENT_KIND_LABEL[a.kind]} {a.mode === "PERCENT" ? `${a.value / 100} %` : ""} · {a.kind === "BONUS" ? "+" : "−"}
                          {formatCLP(a.amount)}
                        </span>
                        <span className="block truncate text-[12.5px] text-ink-2">{a.reason}</span>
                      </span>
                      {!row.approved ? (
                        <button
                          type="button"
                          onClick={() => void voidAdjustment(a.id, ADJUSTMENT_KIND_LABEL[a.kind])}
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-3 hover:text-danger"
                          aria-label={`Anular ${ADJUSTMENT_KIND_LABEL[a.kind].toLowerCase()}`}
                        >
                          <X className="h-4 w-4" />
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {!row.approved ? (
              <div className="flex flex-col gap-3 rounded-2xl border border-line p-4">
                <h3 className="text-sm font-semibold text-ink">Agregar ajuste</h3>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Tipo">
                    <Select
                      value={form.kind}
                      onChange={(v) => setForm({ ...form, kind: v as AdjustmentKind, mode: v === "ADVANCE" ? "AMOUNT" : form.mode })}
                      options={(["BONUS", "DEDUCTION", "ADVANCE"] as const).map((k) => ({ value: k, label: ADJUSTMENT_KIND_LABEL[k] }))}
                      ariaLabel="Tipo de ajuste"
                    />
                  </Field>
                  <Field label="Cómo">
                    <Select
                      value={form.mode}
                      onChange={(v) => setForm({ ...form, mode: v as AdjustmentMode })}
                      options={[{ value: "AMOUNT", label: "Monto fijo" }, ...(form.kind === "ADVANCE" ? [] : [{ value: "PERCENT", label: "% de la base" }])]}
                      ariaLabel="Monto o porcentaje"
                    />
                  </Field>
                </div>
                <Field label={form.mode === "PERCENT" ? "Porcentaje" : "Monto"}>
                  <Input
                    inputMode="decimal"
                    value={form.value}
                    onChange={(e) => setForm({ ...form, value: e.target.value })}
                    trailing={form.mode === "PERCENT" ? "%" : "$"}
                  />
                </Field>
                <Field label="Motivo" hint="Queda en el historial y en la liquidación.">
                  <Input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} maxLength={200} />
                </Field>
                {formError ? (
                  <p role="alert" className="rounded-xl bg-[var(--err-bg)] px-4 py-3 text-sm text-[var(--err-text)]">
                    {formError}
                  </p>
                ) : null}
                <Button variant="secondary" icon={Plus} loading={busy} onClick={() => void addAdjustment()}>
                  Agregar
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </SidePanel>
    </div>
  );
}
