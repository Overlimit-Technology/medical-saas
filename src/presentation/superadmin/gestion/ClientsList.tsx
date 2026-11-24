"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AlertTriangle, Download, Plus, RefreshCw, Search } from "lucide-react";
import type { ClientListDto, ClientRowDto } from "@/server/super-admin/gestion/dto";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { EmptyState, PageHeader, ProgressBar } from "../SuperAdminPrimitives";
import { api, clp } from "../dashboard/format";
import { RowMenu, btnGhost, btnPrimary } from "../dashboard/ui";
import { pageInputClass } from "./GestionUi";
import ClientStatusBadge from "./ClientStatusBadge";
import ChangePlanDialog from "./dialogs/ChangePlanDialog";
import ExtendTrialDialog from "./dialogs/ExtendTrialDialog";
import ReactivateClientDialog from "./dialogs/ReactivateClientDialog";
import RecordPaymentDialog from "./dialogs/RecordPaymentDialog";
import SuspendClientDialog from "./dialogs/SuspendClientDialog";
import { CLIENT_FILTERS, aiBarTone, chileDate, formatPct, formatTokens, type ClientFilter } from "./labels";

const PAGE_SIZE = 20;

type Pending =
  | { kind: "payment"; row: ClientRowDto }
  | { kind: "suspend"; row: ClientRowDto }
  | { kind: "reactivate"; row: ClientRowDto }
  | { kind: "plan"; row: ClientRowDto }
  | { kind: "trial"; row: ClientRowDto };

function NextChargeCell({ row }: { row: ClientRowDto }) {
  const next = row.nextCharge;
  if (row.status === "EN_PRUEBA") {
    return (
      <span>
        <span className="block text-ink">{row.statusNote ?? "En prueba"}</span>
        {row.trialEndsAt && <span className="block text-xs text-ink-2">Termina {chileDate(row.trialEndsAt, false)}</span>}
      </span>
    );
  }
  if (!next) return <span className="text-ink-3">—</span>;
  if (next.status === "OVERDUE" || (next.daysOverdue !== null && next.daysOverdue > 0)) {
    return (
      <span>
        <span className="block font-semibold text-warning">Venció {chileDate(next.dueDate, false)}</span>
        <span className="block text-xs text-ink-2">{clp(next.amount)}</span>
      </span>
    );
  }
  return (
    <span>
      <span className="block text-ink">{chileDate(next.dueDate, false)}</span>
      <span className="block text-xs text-ink-2">
        {clp(next.amount)}
        {next.projected ? " · estimado" : ""}
      </span>
    </span>
  );
}

function AiCell({ row }: { row: ClientRowDto }) {
  const { usedTokens, quota, pct } = row.ai;
  return (
    <div className="min-w-[96px] xl:min-w-[120px]">
      <p className="text-sm tabular-nums text-ink">
        {formatTokens(usedTokens)}
        {quota !== null && <span className="text-ink-2"> · {formatPct(pct)}</span>}
      </p>
      {quota !== null ? (
        <div className="mt-1" aria-hidden="true">
          <ProgressBar value={pct ?? 0} tone={aiBarTone(pct)} />
        </div>
      ) : (
        <p className="text-xs text-ink-3">Sin cuota</p>
      )}
    </div>
  );
}

export default function ClientsList({
  initialQuery,
  initialFilter,
  initialPage,
}: {
  initialQuery: string;
  initialFilter: ClientFilter;
  initialPage: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const confirm = useConfirm();

  const [qInput, setQInput] = useState(initialQuery);
  const [q, setQ] = useState(initialQuery);
  const [filter, setFilter] = useState<ClientFilter>(initialFilter);
  const [page, setPage] = useState(initialPage);
  const [data, setData] = useState<ClientListDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reqId = useRef(0);

  // Busqueda con espera de 300 ms: no se consulta en cada tecla.
  useEffect(() => {
    const next = qInput.trim();
    if (next === q) return;
    const t = setTimeout(() => {
      setQ(next);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [qInput, q]);

  // Mantiene la URL en sincronia para poder compartir o volver al mismo listado.
  useEffect(() => {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (filter !== "todos") sp.set("estado", filter);
    if (page > 1) sp.set("page", String(page));
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [q, filter, page, pathname, router]);

  useEffect(() => {
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    const sp = new URLSearchParams({ estado: filter, page: String(page), pageSize: String(PAGE_SIZE) });
    if (q) sp.set("q", q);
    api<ClientListDto>(`/api/super-admin/clinics/search?${sp.toString()}`)
      .then((res) => {
        if (id !== reqId.current) return;
        setData(res);
        // Si la pagina quedo fuera de rango (p. ej. despues de suspender), vuelve a la ultima con datos.
        const last = Math.max(1, Math.ceil(res.total / res.pageSize));
        if (page > last) setPage(last);
      })
      .catch((err) => id === reqId.current && setError(err instanceof Error ? err.message : "No se pudieron cargar los clientes."))
      .finally(() => id === reqId.current && setLoading(false));
  }, [q, filter, page, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);
  const done = useCallback(() => {
    setPending(null);
    reload();
  }, [reload]);

  const convertTrial = async (row: ClientRowDto) => {
    const ok = await confirm({
      title: `¿Convertir la prueba de ${row.name}?`,
      message:
        row.monthlyPrice && row.monthlyPrice > 0
          ? `Pasa a Activo y empieza a pagar ${clp(row.monthlyPrice)} al mes desde hoy.`
          : "Este cliente no tiene precio mensual: asígnale un plan antes de convertir la prueba.",
      confirmLabel: "Convertir en suscripción",
    });
    if (!ok) return;
    try {
      await api(`/api/super-admin/clinics/${encodeURIComponent(row.id)}/action`, {
        method: "POST",
        json: { action: "end_trial", outcome: "convert" },
      });
      toast({ message: `${row.name} ahora es cliente activo.`, tone: "success" });
      reload();
    } catch (err) {
      toast({ message: err instanceof Error ? err.message : "No se pudo convertir la prueba.", tone: "error" });
    }
  };

  const primaryCta = (row: ClientRowDto) => {
    const cls =
      "inline-flex items-center justify-center whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50";
    const strong = `${cls} bg-[#0e88ab] text-white hover:bg-[#0b7897]`;
    const soft = `${cls} border border-line bg-surface text-ink hover:bg-surface-2`;
    switch (row.status) {
      case "PAGO_VENCIDO":
        return (
          <button type="button" className={strong} onClick={() => setPending({ kind: "payment", row })}>
            Registrar pago
          </button>
        );
      case "EN_PRUEBA":
        return (
          <button type="button" className={strong} onClick={() => void convertTrial(row)}>
            Convertir
          </button>
        );
      case "SUSPENDIDO":
        return (
          <button type="button" className={strong} onClick={() => setPending({ kind: "reactivate", row })}>
            Reactivar
          </button>
        );
      default:
        return (
          <Link href={`/super-admin/clientes/${encodeURIComponent(row.id)}`} className={soft}>
            Ver
          </Link>
        );
    }
  };

  const csvHref = (() => {
    const sp = new URLSearchParams({ format: "csv", estado: filter });
    if (q) sp.set("q", q);
    return `/api/super-admin/clinics/search?${sp.toString()}`;
  })();

  const total = data?.total ?? 0;
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(total, page * PAGE_SIZE);
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const counts = data?.counts;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Gestión"
        title="Clientes"
        description="Todas las clínicas: quiénes son, en qué estado están, cuándo pagan y cuánta IA usan."
        actions={
          <>
            <a href={csvHref} className={btnGhost} download>
              <Download className="h-4 w-4" />
              Exportar CSV
            </a>
            <Link href="/super-admin/clientes/nuevo" className={btnPrimary}>
              <Plus className="h-4 w-4" />
              Nuevo cliente
            </Link>
          </>
        }
      />

      <section aria-label="Filtros" className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-sm lg:flex-row lg:items-end">
        <div className="w-full lg:max-w-sm">
          <label htmlFor="clientes-q" className="mb-1 block text-sm font-medium text-ink">
            Buscar cliente
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
            <input
              id="clientes-q"
              type="search"
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              placeholder="Buscar por nombre, RUT o ciudad"
              className={`${pageInputClass} pl-9`}
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por estado">
          {CLIENT_FILTERS.map((f) => {
            const on = filter === f.key;
            const n = counts ? counts[f.key] : null;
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
                <span className={`rounded-full px-1.5 text-xs tabular-nums ${on ? "bg-white/25" : "bg-surface-2 text-ink-2"}`}>
                  {n ?? "·"}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-line bg-surface shadow-sm" aria-busy={loading}>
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
          <div className="space-y-2 p-4" aria-label="Cargando clientes">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-12 animate-pulse rounded-lg bg-surface-2" />
            ))}
          </div>
        ) : data && data.items.length === 0 ? (
          <div className="p-5">
            <EmptyState title={q || filter !== "todos" ? "Ningún cliente coincide con la búsqueda" : "Todavía no hay clientes"}>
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
                <Link href="/super-admin/clientes/nuevo" className="font-semibold text-accent-strong underline">
                  Crear el primer cliente
                </Link>
              )}
            </EmptyState>
          </div>
        ) : data ? (
          <div className={`overflow-x-auto transition-opacity ${loading ? "opacity-60" : ""}`}>
            <table className="w-full min-w-[640px] text-left text-sm xl:min-w-[900px]">
              <caption className="sr-only">Listado de clientes</caption>
              <thead className="bg-surface-2 text-xs uppercase tracking-wide text-ink-2">
                <tr>
                  <th scope="col" className="px-3 py-3 xl:px-4 font-semibold">Cliente</th>
                  <th scope="col" className="px-3 py-3 xl:px-4 font-semibold">Plan</th>
                  <th scope="col" className="px-3 py-3 xl:px-4 font-semibold">Estado</th>
                  <th scope="col" className="hidden px-3 py-3 xl:px-4 text-right font-semibold xl:table-cell">Usuarios</th>
                  <th scope="col" className="px-3 py-3 xl:px-4 font-semibold">Próximo cobro</th>
                  <th scope="col" className="px-3 py-3 xl:px-4 font-semibold">IA del mes</th>
                  <th scope="col" className="px-3 py-3 xl:px-4 text-right font-semibold">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.items.map((row) => (
                  <tr key={row.id} className="transition hover:bg-surface-2/60">
                    <td className="px-3 py-3 xl:px-4">
                      <Link
                        href={`/super-admin/clientes/${encodeURIComponent(row.id)}`}
                        className="font-semibold text-ink hover:text-[#0e88ab] focus:outline-none focus-visible:underline"
                      >
                        {row.name}
                      </Link>
                      <p className="text-xs text-ink-2">
                        {row.city}
                        {row.taxId ? ` · ${row.taxId}` : ""}
                      </p>
                    </td>
                    <td className="px-3 py-3 xl:px-4 text-ink">
                      {row.plan.name ?? <span className="text-ink-3">Sin plan</span>}
                      {row.monthlyPrice !== null && row.monthlyPrice > 0 && (
                        <p className="text-xs text-ink-2">{clp(row.monthlyPrice)} / mes</p>
                      )}
                      {/* Bajo xl la columna Usuarios se oculta y su dato pasa aqui. */}
                      <p className={`text-xs xl:hidden ${row.users.max !== null && row.users.active > row.users.max ? "font-semibold text-warning" : "text-ink-2"}`}>
                        {row.users.active}
                        {row.users.max !== null ? ` / ${row.users.max}` : ""} {row.users.active === 1 && row.users.max === null ? "usuario" : "usuarios"}
                        {row.users.max !== null && row.users.active > row.users.max ? " · sobre el plan" : ""}
                      </p>
                    </td>
                    <td className="px-3 py-3 xl:px-4">
                      <ClientStatusBadge status={row.status} label={row.statusLabel} />
                      {row.statusNote && row.status !== "EN_PRUEBA" && <p className="mt-1 text-xs text-ink-2">{row.statusNote}</p>}
                    </td>
                    <td className="hidden px-3 py-3 xl:px-4 text-right tabular-nums text-ink xl:table-cell">
                      {row.users.active}
                      {row.users.max !== null && <span className="text-ink-2"> / {row.users.max}</span>}
                      {row.users.max !== null && row.users.active > row.users.max && (
                        <p className="text-xs font-semibold text-warning">Sobre el plan</p>
                      )}
                    </td>
                    <td className="px-3 py-3 xl:px-4">
                      <NextChargeCell row={row} />
                    </td>
                    <td className="px-3 py-3 xl:px-4">
                      <AiCell row={row} />
                    </td>
                    <td className="px-3 py-3 xl:px-4">
                      <div className="flex items-center justify-end gap-1">
                        {primaryCta(row)}
                        <RowMenu
                          label={`Más acciones de ${row.name}`}
                          items={[
                            { label: "Ver ficha", onClick: () => router.push(`/super-admin/clientes/${encodeURIComponent(row.id)}`) },
                            { label: "Registrar pago", onClick: () => setPending({ kind: "payment", row }), hidden: row.status === "PAGO_VENCIDO" },
                            { label: "Cambiar plan", onClick: () => setPending({ kind: "plan", row }) },
                            { label: "Extender prueba", onClick: () => setPending({ kind: "trial", row }), hidden: row.status !== "EN_PRUEBA" },
                            { label: "Reactivar", onClick: () => setPending({ kind: "reactivate", row }), hidden: row.status !== "SUSPENDIDO" },
                            { label: "Suspender", onClick: () => setPending({ kind: "suspend", row }), danger: true, hidden: row.status === "SUSPENDIDO" },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {data && data.items.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-line px-4 py-3 text-sm text-ink-2 sm:flex-row sm:items-center sm:justify-between">
            <span aria-live="polite">
              Mostrando {from}–{to} de {total} {total === 1 ? "cliente" : "clientes"}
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

      {pending?.kind === "payment" && (
        <RecordPaymentDialog
          clinic={{ id: pending.row.id, name: pending.row.name }}
          defaultAmount={pending.row.nextCharge?.amount ?? pending.row.monthlyPrice ?? undefined}
          defaultPeriod={pending.row.nextCharge?.dueDate ? pending.row.nextCharge.dueDate.slice(0, 7) : undefined}
          suspended={pending.row.status === "SUSPENDIDO"}
          onClose={() => setPending(null)}
          onDone={done}
        />
      )}
      {pending?.kind === "suspend" && (
        <SuspendClientDialog
          clinic={{ id: pending.row.id, name: pending.row.name }}
          defaultReason={pending.row.status === "PAGO_VENCIDO" ? "FALTA_PAGO" : "OTRO"}
          onClose={() => setPending(null)}
          onDone={done}
        />
      )}
      {pending?.kind === "reactivate" && (
        <ReactivateClientDialog
          clinic={{ id: pending.row.id, name: pending.row.name, nextChargeDueDate: pending.row.nextCharge?.chargeId && Date.parse(pending.row.nextCharge.dueDate) > Date.now() ? pending.row.nextCharge.dueDate : null }}
          onClose={() => setPending(null)}
          onDone={done}
        />
      )}
      {pending?.kind === "plan" && (
        <ChangePlanDialog
          clinic={{ id: pending.row.id, name: pending.row.name, planId: pending.row.plan.id, monthlyPrice: pending.row.monthlyPrice }}
          onClose={() => setPending(null)}
          onDone={done}
        />
      )}
      {pending?.kind === "trial" && (
        <ExtendTrialDialog
          clinic={{ id: pending.row.id, name: pending.row.name, trialEndsAt: pending.row.trialEndsAt }}
          onClose={() => setPending(null)}
          onDone={done}
        />
      )}
    </div>
  );
}
