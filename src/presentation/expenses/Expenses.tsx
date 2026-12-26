"use client";

import { readableDay } from "@/lib/chileTime";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Download, FileText, Paperclip, Plus, Receipt } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  Field,
  FileButton,
  Input,
  KpiCard,
  Select,
  SidePanel,
  SkeletonRows,
  Textarea,
  formatCLP,
  useConfirm,
  useToast,
} from "@/presentation/ui";
import { PageHead, Segmented, View } from "@/presentation/ui/zs";
import type { BadgeTone } from "@/presentation/ui";
import { addDaysToDateString, chileDateString } from "@/lib/chileTime";
import {
  EXPENSE_METHODS,
  EXPENSE_METHOD_LABEL,
  EXPENSE_STATUSES,
  EXPENSE_STATUS_LABEL,
  monthLabel,
  type DueState,
  type ExpenseMethod,
  type ExpenseStatus,
  type Summary,
} from "@/lib/expenses/summary";
import { useFileViewer } from "@/presentation/common/useFileViewer";

type Item = {
  id: string;
  description: string;
  amount: number;
  date: string;
  dueDate: string | null;
  status: ExpenseStatus;
  paidDate: string | null;
  method: string | null;
  documentRef: string | null;
  notes: string | null;
  supplierId: string | null;
  supplierName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  costCenterId: string | null;
  costCenterName: string | null;
  hasAttachment: boolean;
  attachmentMime?: string | null;
  fromCash: boolean;
  due: DueState | null;
};
type Payable = {
  id: string;
  description: string;
  amount: number;
  date: string;
  dueDate: string | null;
  supplierName: string | null;
  categoryName: string;
  due: DueState | null;
};
type Supplier = {
  id: string;
  name: string;
  taxId: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  active: boolean;
  owed: number;
};
type Named = { id: string; name: string; active?: boolean };
type Tab = "gastos" | "pagar" | "proveedores" | "centros";

const DUE: Record<DueState, { label: string; tone: BadgeTone }> = {
  overdue: { label: "Vencida", tone: "danger" },
  today: { label: "Vence hoy", tone: "warning" },
  soon: { label: "Por vencer", tone: "warning" },
  later: { label: "Al día", tone: "neutral" },
};
const STATUS_TONE: Record<ExpenseStatus, BadgeTone> = { PENDING: "warning", PAID: "success", VOIDED: "neutral" };

async function call<T>(url: string, method = "GET", json?: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, {
      method,
      headers: json !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: json !== undefined ? JSON.stringify(json) : undefined,
      cache: "no-store",
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.ok) return { ok: false, error: body?.error ?? "No se pudo completar. Prueba de nuevo." };
    return { ok: true, data: body as T };
  } catch {
    return { ok: false, error: "Sin conexión. Revisa tu internet y prueba de nuevo." };
  }
}

const emptyExpense = (today: string) => ({
  supplierId: "",
  categoryId: "",
  costCenterId: "",
  description: "",
  amount: "",
  date: today,
  dueDate: "",
  documentRef: "",
  notes: "",
  paidNow: false,
  method: "TRANSFER" as ExpenseMethod,
});

/**
 * GC02 · Caja › Gastos: gastos fuera del turno (por pagar o ya pagados) con proveedor, categoría, centro de costo,
 * vencimiento y respaldo privado; cuentas por pagar con su vencimiento; vista por mes y categoría que se exporta;
 * proveedores y centros de costo. Los egresos del turno de caja aparecen aquí como pagados («desde la caja»).
 */
export default function Expenses({ isAdmin }: { isAdmin: boolean }) {
  const toast = useToast();
  const files = useFileViewer("Respaldo del gasto");
  const confirm = useConfirm();
  const today = chileDateString(new Date());
  const [tab, setTab] = useState<Tab>("gastos");
  const [filters, setFilters] = useState({
    desde: `${addDaysToDateString(today, -150).slice(0, 7)}-01`,
    hasta: today,
    estado: "",
    proveedor: "",
    categoria: "",
    centro: "",
  });
  const [data, setData] = useState<{ items: Item[]; summary: Summary } | null>(null);
  const [payables, setPayables] = useState<{ items: Payable[]; totals: { all: number; overdue: number; soon: number } } | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [centers, setCenters] = useState<Named[]>([]);
  const [categories, setCategories] = useState<Named[]>([]);
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState<Item | "new" | null>(null);
  const [form, setForm] = useState(emptyExpense(today));
  const [file, setFile] = useState<File | null>(null);
  const [paying, setPaying] = useState<{ id: string; description: string; amount: number } | null>(null);
  const [payForm, setPayForm] = useState({ date: today, method: "TRANSFER" as ExpenseMethod, fromShift: false });
  const [supplierEdit, setSupplierEdit] = useState<Supplier | "new" | null>(null);
  const [sForm, setSForm] = useState({ name: "", taxId: "", contactName: "", email: "", phone: "", notes: "" });
  const [newName, setNewName] = useState({ center: "", category: "" });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();

  const loadLists = useCallback(async () => {
    const [s, c, k] = await Promise.all([
      call<{ items: Supplier[] }>("/api/expenses/suppliers?todos=1"),
      call<{ items: Named[] }>("/api/expenses/cost-centers?todos=1"),
      call<{ items: Named[] }>("/api/expenses/categories"),
    ]);
    if (s.ok) setSuppliers(s.data.items);
    if (c.ok) setCenters(c.data.items);
    if (k.ok) setCategories(k.data.items);
  }, []);

  const load = useCallback(async () => {
    setError(false);
    const [g, p] = await Promise.all([
      call<{ data: { items: Item[]; summary: Summary } }>(`/api/expenses?${query}`),
      call<{ data: { items: Payable[]; totals: { all: number; overdue: number; soon: number } } }>("/api/expenses/payables"),
    ]);
    if (!g.ok || !p.ok) return setError(true);
    setData(g.data.data);
    setPayables(p.data.data);
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    void loadLists();
  }, [loadLists]);

  const refresh = () => {
    void load();
    void loadLists();
  };

  // --- gasto ---
  const openExpense = (i: Item | "new") => {
    setFormError(null);
    setFile(null);
    setEditing(i);
    setForm(
      i === "new"
        ? emptyExpense(today)
        : {
            supplierId: i.supplierId ?? "",
            categoryId: i.categoryId ?? "",
            costCenterId: i.costCenterId ?? "",
            description: i.description,
            amount: String(i.amount),
            date: i.date,
            dueDate: i.dueDate ?? "",
            documentRef: i.documentRef ?? "",
            notes: i.notes ?? "",
            paidNow: false,
            method: "TRANSFER",
          },
    );
  };

  const saveExpense = async () => {
    if (!editing) return;
    const amount = Number(form.amount.replace(/\D/g, ""));
    if (!form.description.trim()) return setFormError("Escribe en qué se gastó.");
    if (!amount) return setFormError("Escribe el monto.");
    setSaving(true);
    setFormError(null);
    const payload = {
      supplierId: form.supplierId || null,
      categoryId: form.categoryId || null,
      costCenterId: form.costCenterId || null,
      description: form.description,
      amount,
      date: form.date,
      dueDate: form.dueDate || null,
      documentRef: form.documentRef || null,
      notes: form.notes || null,
      paid: editing === "new" && form.paidNow ? { date: form.date, method: form.method } : null,
    };
    const res =
      editing === "new"
        ? await call<{ item: { id: string } }>("/api/expenses", "POST", payload)
        : await call<{ item: { id: string } }>(`/api/expenses/${editing.id}`, "PATCH", payload);
    if (!res.ok) {
      setSaving(false);
      return setFormError(res.error);
    }
    if (file) {
      const fd = new FormData();
      fd.append("file", file);
      const up = await fetch(`/api/expenses/${res.data.item.id}/attachment`, { method: "POST", body: fd })
        .then((r) => r.json().catch(() => null))
        .catch(() => null);
      if (!up?.ok) toast({ message: `El gasto se guardó, pero el respaldo no: ${up?.error ?? "prueba de nuevo"}.`, tone: "error" });
    }
    setSaving(false);
    toast({ message: "Gasto guardado.", tone: "success" });
    setEditing(null);
    refresh();
  };

  const voidExpense = async (i: Item) => {
    if (
      !(await confirm({
        title: "¿Anular este gasto?",
        message: `${i.description} por ${formatCLP(i.amount)}. Queda en el historial como anulado.`,
        confirmLabel: "Anular",
        tone: "danger",
      }))
    )
      return;
    const res = await call(`/api/expenses/${i.id}`, "DELETE");
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    toast({ message: "Gasto anulado.", tone: "success" });
    refresh();
  };

  const pay = async () => {
    if (!paying) return;
    setSaving(true);
    setFormError(null);
    const res = await call(`/api/expenses/${paying.id}`, "POST", { action: "pay", date: payForm.date, method: payForm.method, fromShift: payForm.fromShift });
    setSaving(false);
    if (!res.ok) return setFormError(res.error);
    toast({ message: payForm.fromShift ? "Pagado desde la caja: quedó como egreso del turno." : "Gasto pagado.", tone: "success" });
    setPaying(null);
    refresh();
  };

  // --- proveedores, centros y categorías ---
  const openSupplier = (sp: Supplier | "new") => {
    setFormError(null);
    setSupplierEdit(sp);
    setSForm(
      sp === "new"
        ? { name: "", taxId: "", contactName: "", email: "", phone: "", notes: "" }
        : { name: sp.name, taxId: sp.taxId ?? "", contactName: sp.contactName ?? "", email: sp.email ?? "", phone: sp.phone ?? "", notes: sp.notes ?? "" },
    );
  };
  const saveSupplier = async (active?: boolean) => {
    if (!supplierEdit) return;
    setSaving(true);
    setFormError(null);
    const payload = { ...sForm, ...(active === undefined ? {} : { active }) };
    const res =
      supplierEdit === "new"
        ? await call("/api/expenses/suppliers", "POST", payload)
        : await call(`/api/expenses/suppliers/${supplierEdit.id}`, "PATCH", payload);
    setSaving(false);
    if (!res.ok) return setFormError(res.error);
    toast({ message: "Proveedor guardado.", tone: "success" });
    setSupplierEdit(null);
    void loadLists();
  };
  const addNamed = async (kind: "center" | "category") => {
    const name = newName[kind].trim();
    if (!name) return;
    const res = await call(kind === "center" ? "/api/expenses/cost-centers" : "/api/expenses/categories", "POST", { name });
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    setNewName({ ...newName, [kind]: "" });
    toast({ message: kind === "center" ? "Centro de costo agregado." : "Categoría agregada.", tone: "success" });
    void loadLists();
  };
  const toggleCenter = async (c: Named) => {
    const res = await call(`/api/expenses/cost-centers/${c.id}`, "PATCH", { name: c.name, active: !c.active });
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    void loadLists();
  };

  const supplierOptions = useMemo(() => suppliers.filter((s) => s.active).map((s) => ({ value: s.id, label: s.name })), [suppliers]);
  const centerOptions = useMemo(() => centers.filter((c) => c.active !== false).map((c) => ({ value: c.id, label: c.name })), [centers]);
  const categoryOptions = useMemo(() => categories.map((c) => ({ value: c.id, label: c.name })), [categories]);
  const summary = data?.summary;
  const maxMonth = Math.max(1, ...(summary?.months.map((m) => m.total) ?? [1]));

  const tabs: Array<{ id: Tab; label: string; count?: number }> = [
    { id: "gastos", label: "Gastos" },
    { id: "pagar", label: "Por pagar", count: payables?.items.length ?? 0 },
    { id: "proveedores", label: "Proveedores", count: suppliers.filter((s) => s.active).length },
    { id: "centros", label: "Centros de costo y categorías" },
  ];

  return (
    <View label="Gastos">
      <Link href="/caja" className="text-[13px] font-semibold text-slate-500 hover:text-slate-900">
        ← Caja
      </Link>
      <PageHead
        tag="Caja"
        title="Pagos"
        accent="y gastos"
        lead="Gastos fuera del turno de caja, cuentas por pagar con su vencimiento y proveedores. Los egresos del turno también aparecen aquí."
        actions={
          isAdmin ? (
            <Button icon={Plus} onClick={() => openExpense("new")}>
              Registrar gasto
            </Button>
          ) : undefined
        }
      />

      {payables && payables.totals.overdue + payables.totals.soon > 0 ? (
        <div role="status" className="rounded-2xl border border-[#e8a020]/40 bg-[var(--warn-bg)] px-4 py-3 text-sm text-[var(--warn-text)]">
          {payables.totals.overdue ? <b>{formatCLP(payables.totals.overdue)} vencido. </b> : null}
          {payables.totals.soon ? <>{formatCLP(payables.totals.soon)} vence en los próximos 7 días. </> : null}
          <button type="button" className="font-semibold underline" onClick={() => setTab("pagar")}>
            Ver cuentas por pagar
          </button>
        </div>
      ) : null}

      <Segmented label="Sección de gastos" value={tab} onChange={setTab} items={tabs} />

      {error ? <ErrorState onRetry={() => void load()} /> : null}

      {tab === "gastos" ? (
        <>
          <Card>
            <div className="grid grid-cols-3 gap-3 max-md:grid-cols-2 xl:grid-cols-6">
              <Field label="Desde">
                <Input type="date" value={filters.desde} onChange={(e) => setFilters({ ...filters, desde: e.target.value })} />
              </Field>
              <Field label="Hasta">
                <Input type="date" value={filters.hasta} onChange={(e) => setFilters({ ...filters, hasta: e.target.value })} />
              </Field>
              <Field label="Estado">
                <Select
                  value={filters.estado}
                  onChange={(v) => setFilters({ ...filters, estado: v })}
                  options={[{ value: "", label: "Todos" }, ...EXPENSE_STATUSES.map((s) => ({ value: s, label: EXPENSE_STATUS_LABEL[s] }))]}
                  ariaLabel="Estado"
                />
              </Field>
              <Field label="Proveedor">
                <Select
                  value={filters.proveedor}
                  onChange={(v) => setFilters({ ...filters, proveedor: v })}
                  options={[{ value: "", label: "Todos" }, ...suppliers.map((s) => ({ value: s.id, label: s.name }))]}
                  ariaLabel="Proveedor"
                />
              </Field>
              <Field label="Categoría">
                <Select
                  value={filters.categoria}
                  onChange={(v) => setFilters({ ...filters, categoria: v })}
                  options={[{ value: "", label: "Todas" }, ...categoryOptions]}
                  ariaLabel="Categoría"
                />
              </Field>
              <Field label="Centro de costo">
                <Select
                  value={filters.centro}
                  onChange={(v) => setFilters({ ...filters, centro: v })}
                  options={[{ value: "", label: "Todos" }, ...centers.map((c) => ({ value: c.id, label: c.name }))]}
                  ariaLabel="Centro de costo"
                />
              </Field>
            </div>
          </Card>

          {!data ? (
            <Card>
              <SkeletonRows rows={4} label="Cargando gastos" />
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
                <KpiCard highlight label="Total del período" value={summary!.totals.total} format={formatCLP} />
                <KpiCard label="Pagado" value={summary!.totals.paid} format={formatCLP} />
                <KpiCard label="Por pagar" value={summary!.totals.pending} format={formatCLP} />
              </div>

              <Card>
                <CardHeader
                  title="Por mes y categoría"
                  action={
                    <a
                      href={`/api/expenses?${query}&formato=csv`}
                      className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-white/70 px-3.5 text-[13px] font-medium text-ink hover:border-accent"
                    >
                      <Download className="h-4 w-4" />
                      Exportar a Excel
                    </a>
                  }
                />
                {summary!.months.length === 0 ? (
                  <p className="text-sm text-ink-2">Sin gastos en el período.</p>
                ) : (
                  <div className="grid gap-6 lg:grid-cols-2">
                    <ul className="flex flex-col gap-2" aria-label="Gastos por mes">
                      {summary!.months.map((m) => (
                        <li key={m.month} className="flex items-center gap-3 text-sm">
                          <span className="w-32 shrink-0 capitalize text-ink-2">{monthLabel(m.month)}</span>
                          <span className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                            <span className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${(m.paid / maxMonth) * 100}%` }} />
                            <span
                              className="absolute inset-y-0 rounded-full bg-[#e8a020]"
                              style={{ left: `${(m.paid / maxMonth) * 100}%`, width: `${(m.pending / maxMonth) * 100}%` }}
                            />
                          </span>
                          <span className="w-28 shrink-0 text-right tabular-nums text-ink">{formatCLP(m.total)}</span>
                        </li>
                      ))}
                      <li className="mt-1 flex gap-4 text-[12px] text-ink-3">
                        <span className="flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full bg-accent" />
                          Pagado
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full bg-[#e8a020]" />
                          Por pagar
                        </span>
                      </li>
                    </ul>
                    <ul className="flex flex-col gap-1.5" aria-label="Gastos por categoría">
                      {summary!.categories.map((c) => (
                        <li key={c.name} className="flex justify-between gap-3 border-b border-line py-1.5 text-sm last:border-b-0">
                          <span className="text-ink">{c.name}</span>
                          <span className="tabular-nums text-ink">
                            {formatCLP(c.total)} <span className="text-ink-3">· {Math.round((c.total / Math.max(1, summary!.totals.total)) * 100)} %</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Card>

              <Card padded={false} className="overflow-hidden">
                {data.items.length === 0 ? (
                  <div className="p-5">
                    <EmptyState icon={Receipt} compact title="No hay gastos con estos filtros" description="Registra el primero o cambia las fechas." />
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-line text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">
                          <th className="px-4 py-2.5">Fecha</th>
                          <th className="px-2 py-2.5">Gasto</th>
                          <th className="px-2 py-2.5">Categoría</th>
                          <th className="px-2 py-2.5 text-right">Monto</th>
                          <th className="px-2 py-2.5">Estado</th>
                          <th className="px-4 py-2.5" />
                        </tr>
                      </thead>
                      <tbody>
                        {data.items.map((i) => (
                          <tr key={i.id} className="border-b border-line align-top last:border-b-0">
                            <td className="whitespace-nowrap px-4 py-2.5 text-ink-2">{readableDay(i.date)}</td>
                            <td className="px-2 py-2.5">
                              <span className="block font-medium text-ink">{i.description}</span>
                              <span className="block text-[12px] text-ink-3">
                                {[i.supplierName, i.documentRef ? `Doc. ${i.documentRef}` : null, i.costCenterName, i.fromCash ? "Desde la caja" : null]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            </td>
                            <td className="px-2 py-2.5 text-ink-2">{i.categoryName ?? "—"}</td>
                            <td className="whitespace-nowrap px-2 py-2.5 text-right font-medium tabular-nums text-ink">{formatCLP(i.amount)}</td>
                            <td className="px-2 py-2.5">
                              <Badge tone={STATUS_TONE[i.status]}>{EXPENSE_STATUS_LABEL[i.status]}</Badge>
                              {i.due && i.due !== "later" ? (
                                <span className="ml-1.5">
                                  <Badge tone={DUE[i.due].tone}>{DUE[i.due].label}</Badge>
                                </span>
                              ) : null}
                              <span className="mt-1 block text-[12px] text-ink-3">
                                {i.status === "PAID" && i.paidDate
                                  ? `Pagado el ${readableDay(i.paidDate)}${i.method ? ` · ${EXPENSE_METHOD_LABEL[i.method as ExpenseMethod] ?? i.method}` : ""}`
                                  : i.dueDate
                                    ? `Vence el ${readableDay(i.dueDate)}`
                                    : null}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right">
                              {i.hasAttachment ? (
                                <button
                                  type="button"
                                  onClick={() => files.open(`/api/expenses/${i.id}/attachment`, i.attachmentMime, `Respaldo · ${i.description}`)}
                                  className="mr-1 inline-grid h-8 w-8 place-items-center rounded-full text-ink-2 hover:text-ink"
                                  aria-label="Ver respaldo"
                                >
                                  <Paperclip className="h-4 w-4" />
                                </button>
                              ) : null}
                              {isAdmin && i.status === "PENDING" ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    setFormError(null);
                                    setPayForm({ date: today, method: "TRANSFER", fromShift: false });
                                    setPaying(i);
                                  }}
                                >
                                  Pagar
                                </Button>
                              ) : null}
                              {isAdmin && i.status !== "VOIDED" ? (
                                <Button size="sm" variant="ghost" onClick={() => openExpense(i)}>
                                  Editar
                                </Button>
                              ) : null}
                              {isAdmin && i.status !== "VOIDED" && !i.fromCash ? (
                                <Button size="sm" variant="ghost" onClick={() => void voidExpense(i)}>
                                  Anular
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
        </>
      ) : null}

      {tab === "pagar" ? (
        <Card padded={false} className="overflow-hidden">
          <div className="px-5 pt-5">
            <CardHeader
              title="Cuentas por pagar"
              description={
                payables
                  ? `${formatCLP(payables.totals.all)} en total. Administración recibe un aviso en la campana ${3} días antes de cada vencimiento.`
                  : undefined
              }
            />
          </div>
          {!payables ? (
            <div className="p-5">
              <SkeletonRows rows={3} label="Cargando cuentas por pagar" />
            </div>
          ) : payables.items.length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon={FileText}
                compact
                title="No hay cuentas por pagar"
                description="Los gastos registrados como «por pagar» aparecen aquí con su vencimiento."
              />
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {payables.items.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                  <span className="min-w-0">
                    <span className="block font-medium text-ink">
                      {p.supplierName ? `${p.supplierName} · ` : ""}
                      {p.description}
                    </span>
                    <span className="block text-[12.5px] text-ink-2">
                      {p.categoryName} · {p.dueDate ? `vence el ${readableDay(p.dueDate)}` : "sin vencimiento"}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    {p.due ? <Badge tone={DUE[p.due].tone}>{DUE[p.due].label}</Badge> : null}
                    <b className="tabular-nums text-ink">{formatCLP(p.amount)}</b>
                    {isAdmin ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setFormError(null);
                          setPayForm({ date: today, method: "TRANSFER", fromShift: false });
                          setPaying(p);
                        }}
                      >
                        Pagar
                      </Button>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}

      {tab === "proveedores" ? (
        <Card>
          <CardHeader
            title="Proveedores"
            action={
              isAdmin ? (
                <Button size="sm" variant="ghost" icon={Plus} onClick={() => openSupplier("new")}>
                  Nuevo proveedor
                </Button>
              ) : undefined
            }
          />
          {suppliers.length === 0 ? (
            <EmptyState compact title="Aún no tienes proveedores" description="Agrégalos para elegirlos al registrar un gasto." />
          ) : (
            <ul className="divide-y divide-line">
              {suppliers.map((sp) => (
                <li key={sp.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block font-medium text-ink">{sp.name}</span>
                    <span className="block text-[12.5px] text-ink-2">
                      {[sp.taxId, sp.contactName, sp.email, sp.phone].filter(Boolean).join(" · ") || "Sin datos de contacto"}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    {!sp.active ? <Badge tone="neutral">Desactivado</Badge> : null}
                    {sp.owed ? <span className="text-sm text-ink-2">Se le debe {formatCLP(sp.owed)}</span> : null}
                    {isAdmin ? (
                      <Button size="sm" variant="ghost" onClick={() => openSupplier(sp)}>
                        Editar
                      </Button>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}

      {tab === "centros" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader title="Centros de costo" description="Para separar gastos por área (p. ej. Kinesiología, Administración)." />
            <ul className="divide-y divide-line">
              {centers.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className={c.active === false ? "text-ink-3" : "text-ink"}>{c.name}</span>
                  {isAdmin ? (
                    <Button size="sm" variant="ghost" onClick={() => void toggleCenter(c)}>
                      {c.active === false ? "Reactivar" : "Desactivar"}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
            {isAdmin ? (
              <div className="mt-3 flex gap-2">
                <Input
                  value={newName.center}
                  onChange={(e) => setNewName({ ...newName, center: e.target.value })}
                  placeholder="Nuevo centro de costo"
                  maxLength={80}
                  aria-label="Nuevo centro de costo"
                />
                <Button variant="secondary" onClick={() => void addNamed("center")}>
                  Agregar
                </Button>
              </div>
            ) : null}
          </Card>
          <Card>
            <CardHeader title="Categorías" description="Las mismas que usan los egresos del turno de caja." />
            <ul className="flex flex-wrap gap-2">
              {categories.map((c) => (
                <li key={c.id}>
                  <Badge tone="neutral">{c.name}</Badge>
                </li>
              ))}
            </ul>
            {isAdmin ? (
              <div className="mt-3 flex gap-2">
                <Input
                  value={newName.category}
                  onChange={(e) => setNewName({ ...newName, category: e.target.value })}
                  placeholder="Nueva categoría"
                  maxLength={60}
                  aria-label="Nueva categoría"
                />
                <Button variant="secondary" onClick={() => void addNamed("category")}>
                  Agregar
                </Button>
              </div>
            ) : null}
          </Card>
        </div>
      ) : null}

      {/* Registrar o editar gasto */}
      <SidePanel
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? "Registrar gasto" : "Editar gasto"}
        description={
          editing && editing !== "new" && editing.fromCash ? "Se pagó desde la caja: el monto no se cambia aquí." : "Proveedor, monto, vencimiento y respaldo."
        }
        width={560}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              Cancelar
            </Button>
            <Button onClick={() => void saveExpense()} loading={saving}>
              Guardar
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Descripción" required>
            <Input
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Ej.: Arriendo de diciembre, guantes y mascarillas"
              maxLength={200}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Monto" required>
              <Input
                inputMode="numeric"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value.replace(/\D/g, "") })}
                disabled={editing !== "new" && editing !== null && editing.fromCash}
              />
            </Field>
            <Field label="N.º de boleta o factura" optional>
              <Input value={form.documentRef} onChange={(e) => setForm({ ...form, documentRef: e.target.value })} maxLength={60} />
            </Field>
          </div>
          <Field label="Proveedor" optional>
            <Select
              value={form.supplierId}
              onChange={(v) => setForm({ ...form, supplierId: v })}
              options={[{ value: "", label: "Sin proveedor" }, ...supplierOptions]}
              ariaLabel="Proveedor"
              searchable
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Categoría" optional>
              <Select
                value={form.categoryId}
                onChange={(v) => setForm({ ...form, categoryId: v })}
                options={[{ value: "", label: "Sin categoría" }, ...categoryOptions]}
                ariaLabel="Categoría"
              />
            </Field>
            <Field label="Centro de costo" optional>
              <Select
                value={form.costCenterId}
                onChange={(v) => setForm({ ...form, costCenterId: v })}
                options={[{ value: "", label: "Sin centro" }, ...centerOptions]}
                ariaLabel="Centro de costo"
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Fecha del gasto">
              <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </Field>
            <Field label="Vence" optional hint="Avisamos 3 días antes.">
              <Input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
            </Field>
          </div>
          {editing === "new" ? (
            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" checked={form.paidNow} onChange={(e) => setForm({ ...form, paidNow: e.target.checked })} />
              Ya está pagado (fuera de la caja)
            </label>
          ) : null}
          {editing === "new" && form.paidNow ? (
            <Field label="Medio de pago">
              <Select
                value={form.method}
                onChange={(v) => setForm({ ...form, method: v as ExpenseMethod })}
                options={EXPENSE_METHODS.map((m) => ({ value: m, label: EXPENSE_METHOD_LABEL[m] }))}
                ariaLabel="Medio de pago"
              />
            </Field>
          ) : null}
          <Field label="Respaldo" optional hint="PDF o foto de la boleta o factura, hasta 10 MB. Solo lo ve Administración y quien ve Reportes.">
            <FileButton label="Adjuntar boleta o factura" fileName={file?.name} accept="application/pdf,image/jpeg,image/png,image/webp" onFile={setFile} onClear={() => setFile(null)} />
          </Field>
          <Field label="Notas" optional>
            <Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} maxLength={500} />
          </Field>
          {formError ? (
            <p role="alert" className="rounded-xl bg-[var(--err-bg)] px-4 py-3 text-sm text-[var(--err-text)]">
              {formError}
            </p>
          ) : null}
        </div>
      </SidePanel>

      {/* Pagar */}
      <SidePanel
        open={paying !== null}
        onClose={() => setPaying(null)}
        title="Pagar gasto"
        description={paying ? `${paying.description} · ${formatCLP(paying.amount)}` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPaying(null)}>
              Cancelar
            </Button>
            <Button onClick={() => void pay()} loading={saving}>
              Registrar pago
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Medio de pago">
            <Select
              value={payForm.method}
              onChange={(v) => setPayForm({ ...payForm, method: v as ExpenseMethod })}
              options={EXPENSE_METHODS.map((m) => ({ value: m, label: EXPENSE_METHOD_LABEL[m] }))}
              ariaLabel="Medio de pago"
            />
          </Field>
          <label className="flex items-start gap-2 text-sm text-ink">
            <input type="checkbox" className="mt-1" checked={payForm.fromShift} onChange={(e) => setPayForm({ ...payForm, fromShift: e.target.checked })} />
            <span>
              Pagar desde la caja abierta
              <span className="block text-[12.5px] text-ink-2">Queda como egreso del turno y se descuenta del arqueo.</span>
            </span>
          </label>
          {!payForm.fromShift ? (
            <Field label="Fecha del pago">
              <Input type="date" value={payForm.date} onChange={(e) => setPayForm({ ...payForm, date: e.target.value })} />
            </Field>
          ) : null}
          {formError ? (
            <p role="alert" className="rounded-xl bg-[var(--err-bg)] px-4 py-3 text-sm text-[var(--err-text)]">
              {formError}
            </p>
          ) : null}
        </div>
      </SidePanel>

      {/* Proveedor */}
      <SidePanel
        open={supplierEdit !== null}
        onClose={() => setSupplierEdit(null)}
        title={supplierEdit === "new" ? "Nuevo proveedor" : "Editar proveedor"}
        footer={
          <>
            {supplierEdit && supplierEdit !== "new" ? (
              <Button variant="ghost" onClick={() => void saveSupplier(!supplierEdit.active)} disabled={saving}>
                {supplierEdit.active ? "Desactivar" : "Reactivar"}
              </Button>
            ) : null}
            <Button variant="ghost" onClick={() => setSupplierEdit(null)}>
              Cancelar
            </Button>
            <Button onClick={() => void saveSupplier()} loading={saving}>
              Guardar
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Nombre" required>
            <Input value={sForm.name} onChange={(e) => setSForm({ ...sForm, name: e.target.value })} maxLength={120} />
          </Field>
          <Field label="RUT" optional>
            <Input value={sForm.taxId} onChange={(e) => setSForm({ ...sForm, taxId: e.target.value })} maxLength={20} />
          </Field>
          <Field label="Contacto" optional>
            <Input value={sForm.contactName} onChange={(e) => setSForm({ ...sForm, contactName: e.target.value })} maxLength={80} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Correo" optional>
              <Input type="email" value={sForm.email} onChange={(e) => setSForm({ ...sForm, email: e.target.value })} maxLength={120} />
            </Field>
            <Field label="Teléfono" optional>
              <Input value={sForm.phone} onChange={(e) => setSForm({ ...sForm, phone: e.target.value })} maxLength={30} />
            </Field>
          </div>
          <Field label="Notas" optional>
            <Textarea rows={2} value={sForm.notes} onChange={(e) => setSForm({ ...sForm, notes: e.target.value })} maxLength={500} />
          </Field>
          {formError ? (
            <p role="alert" className="rounded-xl bg-[var(--err-bg)] px-4 py-3 text-sm text-[var(--err-text)]">
              {formError}
            </p>
          ) : null}
        </div>
      </SidePanel>
      {files.viewer}
    </View>
  );
}
