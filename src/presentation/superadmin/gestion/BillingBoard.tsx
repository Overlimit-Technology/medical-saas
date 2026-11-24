"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AlertTriangle, Banknote, CalendarClock, CalendarPlus, Download, PauseCircle, RefreshCw, Search, Wallet } from "lucide-react";
import type { BillingBoardDto, ChargeRowDto, EmailDeliveryStatus } from "@/server/super-admin/gestion/dto";
import { useConfirm, usePrompt, useToast } from "@/presentation/common/dialogs";
import { EmptyState, PageHeader, StatTile } from "../SuperAdminPrimitives";
import { BarChart } from "../dashboard/charts";
import { api, clp, clpShort } from "../dashboard/format";
import { RowMenu, btnGhost, btnPrimary } from "../dashboard/ui";
import ChargeStatusBadge from "./ChargeStatusBadge";
import ClientActionHost, { type ClientAction } from "./ClientActionHost";
import PaymentReceiptDialog from "./dialogs/PaymentReceiptDialog";
import RecordPaymentDialog from "./dialogs/RecordPaymentDialog";
import { Panel, pageInputClass, tableHead, td, th } from "./GestionUi";
import { BILLING_FILTERS, EMAIL_STATUS_TEXT, chileDate, periodLabel, type BillingFilter } from "./labels";

const PAGE_SIZE = 20;
const DAY_MS = 86_400_000;

const ctaBase =
  "inline-flex items-center justify-center whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-60";
const ctaStrong = `${ctaBase} bg-[#0e88ab] text-white hover:bg-[#0b7897]`;
const ctaSoft = `${ctaBase} border border-line bg-surface text-ink hover:bg-surface-2`;

const isOpen = (r: ChargeRowDto) => r.status === "PENDING" || r.status === "OVERDUE";
const remindedRecently = (r: ChargeRowDto) => Boolean(r.lastReminderAt && Date.now() - Date.parse(r.lastReminderAt) < DAY_MS);

function StatusCell({ row }: { row: ChargeRowDto }) {
  const partial = row.paidAmount > 0 && row.paidAmount < row.amount;
  if (row.clinicSuspended && isOpen(row)) {
    return (
      <span className="space-y-1">
        <ChargeStatusBadge status={row.status} partial={partial} />
        <span className="block text-xs font-semibold text-danger">Cliente suspendido</span>
      </span>
    );
  }
  if (row.status === "OVERDUE") {
    return (
      <ChargeStatusBadge
        status="OVERDUE"
        partial={partial}
        suffix={row.daysOverdue ? `hace ${row.daysOverdue} ${row.daysOverdue === 1 ? "día" : "días"}` : undefined}
      />
    );
  }
  if (row.status === "PAID") return <ChargeStatusBadge status="PAID" suffix={row.paidAt ? `el ${chileDate(row.paidAt, false)}` : undefined} />;
  return <ChargeStatusBadge status={row.status} partial={partial} />;
}

// Cobranza (artboard 5): quien debe pagar, cuando y cuanto. Registra pagos manuales, recordatorios y reactivaciones.
export default function BillingBoard({ initialFilter, initialQuery }: { initialFilter: BillingFilter; initialQuery: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const confirm = useConfirm();
  const prompt = usePrompt();

  const [qInput, setQInput] = useState(initialQuery);
  const [q, setQ] = useState(initialQuery);
  const [filter, setFilter] = useState<BillingFilter>(initialFilter);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<BillingBoardDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [action, setAction] = useState<ClientAction | null>(null);
  const [newPayment, setNewPayment] = useState(false);
  const [receipt, setReceipt] = useState<ChargeRowDto | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const reqId = useRef(0);

  useEffect(() => {
    const next = qInput.trim();
    if (next === q) return;
    const t = setTimeout(() => {
      setQ(next);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [qInput, q]);

  useEffect(() => {
    const sp = new URLSearchParams();
    if (filter !== "todos") sp.set("filtro", filter);
    if (q) sp.set("q", q);
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [filter, q, pathname, router]);

  useEffect(() => {
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    const sp = new URLSearchParams({ filtro: filter, page: String(page), pageSize: String(PAGE_SIZE) });
    if (q) sp.set("q", q);
    api<BillingBoardDto>(`/api/super-admin/billing/charges?${sp.toString()}`)
      .then((res) => {
        if (id !== reqId.current) return;
        setData(res);
        const last = Math.max(1, Math.ceil(res.total / res.pageSize));
        if (page > last) setPage(last);
      })
      .catch((err) => id === reqId.current && setError(err instanceof Error ? err.message : "No se pudo cargar la cobranza."))
      .finally(() => id === reqId.current && setLoading(false));
  }, [filter, q, page, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);
  const done = useCallback(() => {
    setAction(null);
    setNewPayment(false);
    reload();
  }, [reload]);

  const remind = async (row: ChargeRowDto) => {
    setBusyId(row.id);
    try {
      const res = await api<{ email: EmailDeliveryStatus; error?: string | null }>(
        `/api/super-admin/billing/charges/${encodeURIComponent(row.id)}/remind`,
        { method: "POST", json: {} }
      );
      if (res.email === "FALLIDO") {
        toast({ message: `Recordatorio a ${row.clinicName}: ${EMAIL_STATUS_TEXT.FALLIDO}${res.error ? ` ${res.error}` : ""}`, tone: "error" });
      } else {
        toast({ message: `Recordatorio a ${row.clinicName}. ${EMAIL_STATUS_TEXT[res.email]}`, tone: res.email === "SIMULADO" ? "info" : "success" });
      }
      reload();
    } catch (err) {
      toast({ message: err instanceof Error ? err.message : "No se pudo enviar el recordatorio.", tone: "error" });
    } finally {
      setBusyId(null);
    }
  };

  const voidCharge = async (row: ChargeRowDto) => {
    const reason = await prompt({
      title: `¿Anular el cobro de ${periodLabel(row.period)} de ${row.clinicName}?`,
      message: "El cobro deja de contar como deuda. Solo se pueden anular cobros sin pagos. Queda registrado en la actividad del cliente.",
      label: "Motivo",
      placeholder: "Ej.: se acordó no cobrar este mes.",
      confirmLabel: "Anular cobro",
      multiline: true,
      validate: (v) => (v.trim().length < 3 ? "Escribe el motivo (al menos 3 caracteres)." : v.trim().length > 300 ? "Hasta 300 caracteres." : null),
    });
    if (reason === null) return;
    setBusyId(row.id);
    try {
      await api(`/api/super-admin/billing/charges/${encodeURIComponent(row.id)}/void`, { method: "POST", json: { reason: reason.trim() } });
      toast({ message: `Cobro de ${periodLabel(row.period)} de ${row.clinicName} anulado.`, tone: "success" });
      reload();
    } catch (err) {
      toast({ message: err instanceof Error ? err.message : "No se pudo anular el cobro.", tone: "error" });
    } finally {
      setBusyId(null);
    }
  };

  const generate = async () => {
    const ok = await confirm({
      title: "¿Generar los cobros del mes?",
      message:
        "Crea los cobros del mes actual y del siguiente para los clientes activos con precio. Los que ya existen no se duplican, y los pendientes con fecha pasada quedan como vencidos.",
      confirmLabel: "Generar cobros",
    });
    if (!ok) return;
    setGenerating(true);
    try {
      const res = await api<{ created: number; overdueMarked: number; pastDueClinics: number }>("/api/super-admin/billing/charges/generate", {
        method: "POST",
        json: {},
      });
      const parts = [
        res.created === 0 ? "No había cobros nuevos por crear" : `Se ${res.created === 1 ? "creó 1 cobro" : `crearon ${res.created} cobros`}`,
        res.overdueMarked > 0 ? `${res.overdueMarked} ${res.overdueMarked === 1 ? "pasó" : "pasaron"} a vencido` : null,
        res.pastDueClinics > 0 ? `${res.pastDueClinics} ${res.pastDueClinics === 1 ? "cliente quedó" : "clientes quedaron"} con pago vencido` : null,
      ].filter(Boolean);
      toast({ message: `${parts.join("; ")}.`, tone: "success" });
      reload();
    } catch (err) {
      toast({ message: err instanceof Error ? err.message : "No se pudieron generar los cobros.", tone: "error" });
    } finally {
      setGenerating(false);
    }
  };

  const primaryCta = (row: ChargeRowDto) => {
    const clinic = { id: row.clinicId, name: row.clinicName };
    if (row.clinicSuspended && isOpen(row)) {
      return (
        <button type="button" className={ctaStrong} onClick={() => setAction({ kind: "reactivate", clinic })}>
          Reactivar
        </button>
      );
    }
    if (row.status === "OVERDUE") {
      return (
        <button
          type="button"
          className={ctaStrong}
          onClick={() => setAction({ kind: "payment", clinic, period: row.period, amount: row.amount - row.paidAmount, suspended: row.clinicSuspended })}
        >
          Registrar pago
        </button>
      );
    }
    if (row.status === "PENDING") {
      const recent = remindedRecently(row);
      return (
        <button
          type="button"
          className={ctaSoft}
          disabled={recent || busyId === row.id}
          title={recent ? "Ya se envió un recordatorio en las últimas 24 horas." : undefined}
          onClick={() => void remind(row)}
        >
          {busyId === row.id ? "Enviando..." : recent ? "Recordatorio enviado" : "Enviar recordatorio"}
        </button>
      );
    }
    if (row.status === "PAID") {
      return (
        <button type="button" className={ctaSoft} onClick={() => setReceipt(row)}>
          Ver comprobante
        </button>
      );
    }
    return (
      <Link href={`/super-admin/clientes/${encodeURIComponent(row.clinicId)}?tab=pagos`} className={ctaSoft}>
        Ver cliente
      </Link>
    );
  };

  const csvHref = (() => {
    const sp = new URLSearchParams({ format: "csv", filtro: filter });
    if (q) sp.set("q", q);
    return `/api/super-admin/billing/charges?${sp.toString()}`;
  })();

  const chart = useMemo(() => {
    if (!data) return null;
    const points = [
      { label: "Vencido", tooltipLabel: "Vencido sin pagar", values: { amount: data.kpis.overdueAmount } },
      ...data.weekly.map((w, i) => ({
        label: i === 0 ? "Esta sem." : `Sem. ${i + 1}`,
        tooltipLabel: `Semana del ${chileDate(`${w.weekStart}T12:00:00-03:00`, false)}`,
        values: { amount: w.amount },
      })),
    ];
    return points;
  }, [data]);

  const k = data?.kpis;
  const total = data?.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(total, page * PAGE_SIZE);
  const collectedPct = k && k.expectedThisMonth > 0 ? Math.round((k.collectedThisMonth / k.expectedThisMonth) * 100) : null;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Gestión"
        title="Cobranza"
        description="Quién debe pagar, cuándo y cuánto. Aquí registras pagos manuales y reactivas clientes."
        actions={
          <>
            <a href={csvHref} className={btnGhost} download>
              <Download className="h-4 w-4" />
              Exportar CSV
            </a>
            <button type="button" className={btnGhost} onClick={() => void generate()} disabled={generating}>
              <CalendarPlus className="h-4 w-4" />
              {generating ? "Generando..." : "Generar cobros del mes"}
            </button>
            <button type="button" className={btnPrimary} onClick={() => setNewPayment(true)}>
              <Banknote className="h-4 w-4" />
              Registrar pago manual
            </button>
          </>
        }
      />

      <section aria-label="Indicadores" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {k ? (
          <>
            <StatTile
              label="Cobrado este mes"
              value={clp(k.collectedThisMonth)}
              sub={collectedPct === null ? "Sin cobros este mes" : `${collectedPct} % de lo esperado (${clp(k.expectedThisMonth)})`}
              icon={Wallet}
              tone="emerald"
            />
            <StatTile
              label="Por cobrar (7 días)"
              value={clp(k.dueNext7Days)}
              sub={`${k.dueNext7DaysClients} ${k.dueNext7DaysClients === 1 ? "cliente" : "clientes"}`}
              icon={CalendarClock}
              tone="cyan"
            />
            <StatTile
              label="Vencido"
              value={clp(k.overdueAmount)}
              sub={`${k.overdueClients} ${k.overdueClients === 1 ? "cliente" : "clientes"}`}
              icon={AlertTriangle}
              tone={k.overdueAmount > 0 ? "amber" : "slate"}
            />
            <StatTile
              label="Suspendidos por impago"
              value={k.suspendedForNonPayment}
              sub="Se reactivan al registrar el pago"
              icon={PauseCircle}
              tone={k.suspendedForNonPayment > 0 ? "rose" : "slate"}
            />
          </>
        ) : (
          Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-surface" />)
        )}
      </section>

      <div className="grid gap-4 xl:grid-cols-3 [&>*]:min-w-0">
        <div className="space-y-4 xl:col-span-2">
          <section aria-label="Filtros" className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-sm lg:flex-row lg:items-end">
            <div className="w-full lg:max-w-xs">
              <label htmlFor="cobranza-q" className="mb-1 block text-sm font-medium text-ink">
                Buscar cliente
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
                <input
                  id="cobranza-q"
                  type="search"
                  value={qInput}
                  onChange={(e) => setQInput(e.target.value)}
                  placeholder="Nombre, RUT o ciudad"
                  className={`${pageInputClass} pl-9`}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar cobros">
              {BILLING_FILTERS.map((f) => {
                const on = filter === f.key;
                const n = data ? data.counts[f.key] : null;
                return (
                  <button
                    key={f.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      setFilter(f.key);
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                      on ? "border-[#0e88ab] bg-[#0e88ab] text-white" : "border-line bg-surface text-ink hover:bg-surface-2"
                    }`}
                  >
                    {f.label}
                    <span className={`rounded-full px-1.5 text-xs tabular-nums ${on ? "bg-white/25" : "bg-surface-2 text-ink-2"}`}>{n ?? "·"}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="overflow-hidden rounded-xl border border-line bg-surface shadow-sm" aria-busy={loading} aria-label="Cobros">
            {error ? (
              <div className="flex flex-col items-center gap-3 p-8 text-center" role="alert">
                <AlertTriangle className="h-6 w-6 text-danger" aria-hidden="true" />
                <p className="text-sm text-ink">{error}</p>
                <button type="button" className={btnGhost} onClick={reload}>
                  <RefreshCw className="h-4 w-4" />
                  Reintentar
                </button>
              </div>
            ) : !data && loading ? (
              <div className="space-y-2 p-4" role="status" aria-label="Cargando cobros">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="h-12 animate-pulse rounded-lg bg-surface-2" />
                ))}
              </div>
            ) : data && data.rows.length === 0 ? (
              <div className="p-5">
                <EmptyState title={q || filter !== "todos" ? "Ningún cobro coincide con el filtro" : "Todavía no hay cobros"}>
                  {q || filter !== "todos" ? (
                    <button
                      type="button"
                      className="font-semibold text-accent-strong underline"
                      onClick={() => {
                        setQInput("");
                        setQ("");
                        setFilter("todos");
                        setPage(1);
                      }}
                    >
                      Limpiar filtros
                    </button>
                  ) : (
                    "Los cobros se generan cada mes para los clientes activos con precio mensual. Las pruebas gratuitas no tienen cobros."
                  )}
                </EmptyState>
              </div>
            ) : data ? (
              <div className={`overflow-x-auto transition-opacity ${loading ? "opacity-60" : ""}`}>
                <table className="w-full min-w-[720px] text-left text-sm">
                  <caption className="sr-only">Cobros de suscripción de los clientes</caption>
                  <thead className={tableHead}>
                    <tr>
                      <th scope="col" className={th}>Cliente</th>
                      <th scope="col" className={th}>Concepto</th>
                      <th scope="col" className={`${th} text-right`}>Monto</th>
                      <th scope="col" className={th}>Vence</th>
                      <th scope="col" className={th}>Estado</th>
                      <th scope="col" className={`${th} text-right`}>Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.rows.map((row) => {
                      const partial = row.paidAmount > 0 && row.paidAmount < row.amount;
                      return (
                        <tr key={row.id} className={`transition hover:bg-surface-2/60 ${row.status === "VOID" ? "text-ink-3" : ""}`}>
                          <td className={td}>
                            <Link
                              href={`/super-admin/clientes/${encodeURIComponent(row.clinicId)}?tab=pagos`}
                              className="font-semibold text-ink hover:text-[#0e88ab] focus:outline-none focus-visible:underline"
                            >
                              {row.clinicName}
                            </Link>
                          </td>
                          <td className={td}>
                            {row.planName ?? "Suscripción"} · {periodLabel(row.period)}
                          </td>
                          <td className={`${td} text-right tabular-nums`}>
                            {clp(partial ? row.amount - row.paidAmount : row.amount)}
                            {partial && <span className="block text-xs text-ink-2">saldo de {clp(row.amount)}</span>}
                          </td>
                          <td className={`${td} whitespace-nowrap`}>{chileDate(row.dueDate, false)}</td>
                          <td className={td}>
                            <StatusCell row={row} />
                            {row.lastReminderAt && isOpen(row) && (
                              <p className="mt-1 whitespace-nowrap text-xs text-ink-2">
                                Recordado el {chileDate(row.lastReminderAt, false)}
                                {row.reminderCount > 1 ? ` (${row.reminderCount} veces)` : ""}
                              </p>
                            )}
                          </td>
                          <td className={td}>
                            <div className="flex items-center justify-end gap-1">
                              {primaryCta(row)}
                              <RowMenu
                                label={`Más acciones del cobro de ${row.clinicName}`}
                                items={[
                                  { label: "Ver ficha del cliente", onClick: () => router.push(`/super-admin/clientes/${encodeURIComponent(row.clinicId)}?tab=pagos`) },
                                  {
                                    label: "Registrar pago",
                                    hidden: !isOpen(row) || (row.status === "OVERDUE" && !row.clinicSuspended),
                                    onClick: () =>
                                      setAction({
                                        kind: "payment",
                                        clinic: { id: row.clinicId, name: row.clinicName },
                                        period: row.period,
                                        amount: row.amount - row.paidAmount,
                                        suspended: row.clinicSuspended,
                                      }),
                                  },
                                  { label: "Enviar recordatorio", hidden: !isOpen(row) || remindedRecently(row) || (row.status === "PENDING" && !row.clinicSuspended), onClick: () => void remind(row) },
                                  { label: "Ver comprobante", hidden: row.paidAmount <= 0 || row.status === "PAID", onClick: () => setReceipt(row) },
                                  { label: "Anular cobro", danger: true, hidden: !isOpen(row) || row.paidAmount > 0, onClick: () => void voidCharge(row) },
                                ]}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}

            {data && data.rows.length > 0 && (
              <div className="flex flex-col gap-2 border-t border-line px-4 py-3 text-sm text-ink-2 sm:flex-row sm:items-center sm:justify-between">
                <span aria-live="polite">
                  Mostrando {from}–{to} de {total} {total === 1 ? "cobro" : "cobros"}
                </span>
                <span className="flex items-center gap-2">
                  <button type="button" className={btnGhost} disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                    Anterior
                  </button>
                  <span className="tabular-nums">
                    {page} / {lastPage}
                  </span>
                  <button type="button" className={btnGhost} disabled={page >= lastPage || loading} onClick={() => setPage((p) => p + 1)}>
                    Siguiente
                  </button>
                </span>
              </div>
            )}
          </section>
        </div>

        <div className="space-y-4">
          <Panel title="Cobros esperados por semana" description="Saldo por cobrar según la fecha de vencimiento">
            {chart ? (
              chart.every((p) => p.values.amount === 0) ? (
                <EmptyState title="Nada por cobrar en las próximas semanas" />
              ) : (
                <BarChart
                  hideLegend
                  ariaLabel={`Cobros esperados: ${chart.map((p) => `${p.tooltipLabel} ${clp(p.values.amount)}`).join(", ")}`}
                  points={chart}
                  series={[{ key: "amount", label: "Por cobrar", color: "#0e88ab", format: clp }]}
                  yFormat={clpShort}
                  barColor={(_, i) => (i === 0 ? "#f59e0b" : undefined)}
                />
              )
            ) : (
              <div className="h-48 animate-pulse rounded-lg bg-surface-2" />
            )}
          </Panel>

          <section className="rounded-xl border border-cyan-200 bg-accent-soft p-5 shadow-sm">
            <h2 className="text-base font-semibold text-ink">¿Pagó fuera del sistema?</h2>
            <p className="mt-1 text-sm text-ink-2">
              Registra el pago a mano: eliges el cliente, el monto, la fecha y el método. Si estaba suspendido, puedes reactivarlo en el mismo paso.
            </p>
            <button type="button" className={`${btnPrimary} mt-3`} onClick={() => setNewPayment(true)}>
              Registrar pago manual
            </button>
          </section>
        </div>
      </div>

      {/* Sin cliente elegido: el dialogo muestra el selector de clientes. */}
      {newPayment && <RecordPaymentDialog onClose={() => setNewPayment(false)} onDone={done} />}
      {action && <ClientActionHost action={action} onClose={() => setAction(null)} onDone={done} />}
      {receipt && <PaymentReceiptDialog charge={receipt} onClose={() => setReceipt(null)} />}
    </div>
  );
}
