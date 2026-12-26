"use client";

import { readableDay } from "@/lib/chileTime";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Download, Handshake } from "lucide-react";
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
  SkeletonRows,
  formatCLP,
  useToast,
} from "@/presentation/ui";
import { PageHead, View } from "@/presentation/ui/zs";
import { RECEIVABLE_STATUSES, RECEIVABLE_STATUS_LABEL, type ReceivableStatus } from "@/lib/agreements/coverage";
import { addDaysToDateString, chileDateString } from "@/lib/chileTime";
import type { BadgeTone } from "@/presentation/ui";

type Item = {
  id: string;
  agreementId: string;
  agreementName: string;
  saleNumber: number | null;
  saleTotal: number | null;
  patientName: string | null;
  patientRun: string | null;
  memberNumber: string | null;
  amount: number;
  status: ReceivableStatus;
  detail: Array<{ description: string; quantity: number }>;
  invoiceRef: string | null;
  dueDate: string | null;
  paidAt: string | null;
  paidAmount: number | null;
  createdAt: string;
};
type Group = { agreementId: string; name: string; count: number; pending: number; invoiced: number; paid: number };
type Data = { items: Item[]; byAgreement: Group[]; agreements: Array<{ id: string; name: string }>; desde: string; hasta: string };

const TONE: Record<ReceivableStatus, BadgeTone> = { PENDING: "warning", INVOICED: "accent", PAID: "success", VOIDED: "neutral" };
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("es-CL", { day: "numeric", month: "short", timeZone: "America/Santiago" });

/**
 * GC05 · Reportes › Convenios: atenciones con convenio, lo que debe cada entidad y su estado (por facturar,
 * facturada, pagada). Administración marca la factura (N.º, la emisión es OP06) y el pago. Se exporta a Excel (CSV).
 */
export default function AgreementsReport({ isAdmin }: { isAdmin: boolean }) {
  const toast = useToast();
  const today = chileDateString(new Date());
  const [filters, setFilters] = useState({ convenio: "", estado: "", desde: addDaysToDateString(today, -89), hasta: today });
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState(false);
  const [acting, setActing] = useState<{ item: Item; action: "invoice" | "pay" } | null>(null);
  const [form, setForm] = useState({ ref: "", date: today, amount: "" });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch(`/api/agreements/receivables?${query}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error();
      setData(json.data);
    } catch {
      setError(true);
    }
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (item: Item, body: Record<string, unknown>) => {
    setSaving(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/agreements/receivables/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        const message = json?.error ?? "No se pudo actualizar.";
        if (acting) setFormError(message);
        else toast({ message, tone: "error" });
        return;
      }
      toast({ message: "Cuenta actualizada.", tone: "success" });
      setActing(null);
      void load();
    } finally {
      setSaving(false);
    }
  };

  const totals = (data?.byAgreement ?? []).reduce(
    (a, g) => ({ pending: a.pending + g.pending, invoiced: a.invoiced + g.invoiced, paid: a.paid + g.paid, count: a.count + g.count }),
    { pending: 0, invoiced: 0, paid: 0, count: 0 },
  );

  return (
    <View label="Convenios">
      <Link href="/reportes" className="text-[13px] font-semibold text-slate-500 hover:text-slate-900">
        ← Reportes
      </Link>
      <PageHead
        tag="Reportes"
        title="Convenios"
        accent="y cuentas por cobrar"
        lead="Atenciones cobradas con convenio y lo que cada entidad le debe a la sede."
        actions={
          <a
            href={`/api/agreements/receivables?${query}&formato=csv`}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-white/70 px-4 text-sm font-medium text-ink hover:border-accent"
          >
            <Download className="h-4 w-4" />
            Exportar a Excel
          </a>
        }
      />

      <Card>
        <div className="grid grid-cols-4 gap-3 max-md:grid-cols-2">
          <Field label="Convenio">
            <Select
              value={filters.convenio}
              onChange={(v) => setFilters({ ...filters, convenio: v })}
              options={[{ value: "", label: "Todos" }, ...(data?.agreements ?? []).map((a) => ({ value: a.id, label: a.name }))]}
              ariaLabel="Convenio"
            />
          </Field>
          <Field label="Estado">
            <Select
              value={filters.estado}
              onChange={(v) => setFilters({ ...filters, estado: v })}
              options={[{ value: "", label: "Todos" }, ...RECEIVABLE_STATUSES.map((st) => ({ value: st, label: RECEIVABLE_STATUS_LABEL[st] }))]}
              ariaLabel="Estado"
            />
          </Field>
          <Field label="Desde">
            <Input type="date" value={filters.desde} onChange={(e) => setFilters({ ...filters, desde: e.target.value })} />
          </Field>
          <Field label="Hasta">
            <Input type="date" value={filters.hasta} onChange={(e) => setFilters({ ...filters, hasta: e.target.value })} />
          </Field>
        </div>
      </Card>

      {error ? (
        <ErrorState onRetry={() => void load()} />
      ) : !data ? (
        <Card>
          <SkeletonRows rows={4} label="Cargando convenios" />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-4 max-md:grid-cols-2">
            <KpiCard label="Atenciones" value={totals.count} />
            <KpiCard highlight label="Por facturar" value={totals.pending} format={formatCLP} />
            <KpiCard label="Facturado sin pagar" value={totals.invoiced} format={formatCLP} />
            <KpiCard label="Pagado" value={totals.paid} format={formatCLP} />
          </div>

          {data.byAgreement.length ? (
            <Card>
              <CardHeader title="Por entidad" />
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">
                      <th className="px-2 py-2">Convenio</th>
                      <th className="px-2 py-2 text-right">Atenciones</th>
                      <th className="px-2 py-2 text-right">Por facturar</th>
                      <th className="px-2 py-2 text-right">Facturado</th>
                      <th className="px-2 py-2 text-right">Pagado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.byAgreement.map((g) => (
                      <tr key={g.agreementId} className="border-b border-line last:border-b-0">
                        <td className="px-2 py-2 font-medium text-ink">{g.name}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{g.count}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatCLP(g.pending)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatCLP(g.invoiced)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatCLP(g.paid)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}

          <Card padded={false} className="overflow-hidden">
            <div className="px-5 pt-5">
              <CardHeader title="Atenciones con convenio" description={`Del ${readableDay(data.desde)} al ${readableDay(data.hasta)}.`} />
            </div>
            {data.items.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={Handshake}
                  compact
                  title="No hay atenciones con convenio en este período"
                  description="Al cobrar en la caja con un convenio, la parte de la entidad aparece aquí."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">
                      <th className="px-4 py-2">Fecha</th>
                      <th className="px-2 py-2">Paciente</th>
                      <th className="px-2 py-2">Convenio</th>
                      <th className="px-2 py-2">Prestaciones</th>
                      <th className="px-2 py-2 text-right">Monto</th>
                      <th className="px-2 py-2">Estado</th>
                      <th className="px-4 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((i) => (
                      <tr key={i.id} className="border-b border-line align-top last:border-b-0">
                        <td className="whitespace-nowrap px-4 py-2.5 text-ink-2">
                          {dayOf(i.createdAt)}
                          {i.saleNumber ? <span className="block text-[12px] text-ink-3">Cobro N.º {i.saleNumber}</span> : null}
                        </td>
                        <td className="px-2 py-2.5">
                          <span className="block font-medium text-ink">{i.patientName ?? "—"}</span>
                          {i.memberNumber ? <span className="block text-[12px] text-ink-3">Afiliado {i.memberNumber}</span> : null}
                        </td>
                        <td className="px-2 py-2.5 text-ink">{i.agreementName}</td>
                        <td className="px-2 py-2.5 text-ink-2">{i.detail.map((d) => `${d.quantity} × ${d.description}`).join(" · ")}</td>
                        <td className="whitespace-nowrap px-2 py-2.5 text-right font-medium tabular-nums text-ink">{formatCLP(i.amount)}</td>
                        <td className="px-2 py-2.5">
                          <Badge tone={TONE[i.status]}>{RECEIVABLE_STATUS_LABEL[i.status]}</Badge>
                          {i.invoiceRef ? (
                            <span className="mt-1 block text-[12px] text-ink-3">
                              Factura {i.invoiceRef}
                              {i.dueDate ? ` · vence el ${readableDay(i.dueDate)}` : ""}
                            </span>
                          ) : null}
                          {i.status === "PAID" && i.paidAmount !== null && i.paidAmount !== i.amount ? (
                            <span className="mt-1 block text-[12px] text-ink-3">Pagó {formatCLP(i.paidAmount)}</span>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right">
                          {isAdmin && i.status === "PENDING" ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setFormError(null);
                                setForm({ ref: "", date: today, amount: "" });
                                setActing({ item: i, action: "invoice" });
                              }}
                            >
                              Facturada
                            </Button>
                          ) : null}
                          {isAdmin && (i.status === "PENDING" || i.status === "INVOICED") ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setFormError(null);
                                setForm({ ref: "", date: today, amount: String(i.amount) });
                                setActing({ item: i, action: "pay" });
                              }}
                            >
                              Pagada
                            </Button>
                          ) : null}
                          {isAdmin && (i.status === "INVOICED" || i.status === "PAID") ? (
                            <Button size="sm" variant="ghost" onClick={() => void act(i, { action: "reopen" })} disabled={saving}>
                              Deshacer
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      <SidePanel
        open={acting !== null}
        onClose={() => setActing(null)}
        title={acting?.action === "invoice" ? "Marcar como facturada" : "Registrar el pago de la entidad"}
        description={
          acting
            ? `${acting.item.agreementName} · ${formatCLP(acting.item.amount)}${acting.item.patientName ? ` · ${acting.item.patientName}` : ""}`
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setActing(null)}>
              Cancelar
            </Button>
            <Button
              loading={saving}
              onClick={() =>
                acting &&
                void act(
                  acting.item,
                  acting.action === "invoice"
                    ? { action: "invoice", invoiceRef: form.ref, invoicedAt: form.date }
                    : { action: "pay", paidAmount: Number(form.amount.replace(/\D/g, "")) || 0, paymentRef: form.ref || null, paidAt: form.date },
                )
              }
            >
              Guardar
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {acting?.action === "pay" ? (
            <Field label="Monto pagado" hint="Si la entidad pagó menos, escribe lo que llegó.">
              <Input inputMode="numeric" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value.replace(/\D/g, "") })} />
            </Field>
          ) : null}
          <Field
            label={acting?.action === "invoice" ? "N.º de factura" : "Referencia del pago"}
            optional={acting?.action === "pay"}
            hint={acting?.action === "invoice" ? "La factura a la entidad se emite fuera por ahora (OP06)." : undefined}
          >
            <Input value={form.ref} onChange={(e) => setForm({ ...form, ref: e.target.value })} maxLength={60} />
          </Field>
          <Field label={acting?.action === "invoice" ? "Fecha de la factura" : "Fecha del pago"}>
            <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </Field>
          {formError ? (
            <p role="alert" className="rounded-xl bg-[var(--err-bg)] px-4 py-3 text-sm text-[var(--err-text)]">
              {formError}
            </p>
          ) : null}
        </div>
      </SidePanel>
    </View>
  );
}
