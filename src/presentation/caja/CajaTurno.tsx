"use client";

import OpenFromLink from "@/presentation/shell/OpenFromLink";
import { DateField } from "@/presentation/ui/DateField";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Ban, Banknote, Download, History, Lock, MonitorSmartphone, Plus, Printer, Receipt, RotateCcw, Unlock, Wallet, Globe, Scale } from "lucide-react";
import { Button, Field, Input, MoreMenu, Select, SidePanel, Textarea, formatCLP } from "@/presentation/ui";
import { EmptyState, Loading, Notice, PageHead, Segmented, Stat, StatusPill, View, btnClass, zs } from "@/presentation/ui/zs";
import { toast } from "@/presentation/ui/toast";
import { refreshShell } from "@/presentation/shell/useShell";
import { useClinicEvents } from "@/presentation/recepcion/useClinicEvents";
import SalePanel, { type SalePrefill } from "./SalePanel";

type Movement = { id: string; kind: "PAYMENT" | "EXPENSE" | "WITHDRAWAL" | "INCOME" | "REFUND"; at: string; amount: number; method: string; label: string; by: string; voided: boolean; saleId: string | null };
type Shift = {
  id: string; status: string; registerId: string; registerName: string; openedAt: string; openedByName: string; holderId: string; holderName: string; openingAmount: number;
  closedAt: string | null; closedByName: string | null; expectedTotal: number | null; countedTotal: number | null; difference: number | null; closeComment: string | null;
  counts: { byMethod: Array<{ method: string; expected: number; counted: number; difference: number }> } | null; mine: boolean;
};
type Overview = {
  shift: Shift | null;
  totals?: { income: number; expense: number; net: number; sales: number };
  expected?: Record<string, number>;
  movements?: Movement[];
  registers: Array<{ id: string; name: string; openShift: { id: string; holderId: string } | null }>;
  settings: { discountLimitPercent: number };
};
type Catalog = {
  categories: Array<{ id: string; name: string }>;
  cashiers: Array<{ id: string; name: string }>;
  pending: Array<{ id: string; startAt: string; patientId: string; patientName: string; doctorId: string | null; doctorName: string }>;
  terminals: { mode: string; defaultTerminalId: string | null; items: Array<{ id: string; name: string; providerTerminalId: string; registerName: string | null; lastStatus: string | null }> };
  isAdmin: boolean;
};
type Debt = { saleId: string; number: number; patientName: string; phone: string | null; total: number; balance: number; days: number };
/** GC08: presupuestos aceptados con etapas por cobrar. */
type PendingBudget = { id: string; number: number; title: string; patientName: string; phone: string | null; acceptedTotal: number; pending: number; items: Array<{ id: string; stage: string | null; description: string; pending: number }> };
type Report = {
  desde: string; hasta: string;
  totals: Record<"collected" | "sold" | "discounts" | "ticket" | "sales" | "voids" | "refunded", number>;
  previous: Record<"collected" | "sold" | "discounts" | "ticket" | "sales" | "voids" | "refunded", number>;
  byDay: Array<{ key: string; value: number }>; byMethod: Array<{ key: string; value: number }>; byDoctor: Array<{ key: string; value: number }>; commissions: Array<{ key: string; value: number }>; topItems: Array<{ key: string; value: number }>;
};
type Tab = "cobrar" | "movimientos" | "deudas" | "presupuestos" | "reportes" | "terminales";

const METHOD_LABEL: Record<string, string> = { CASH: "Efectivo", DEBIT: "Débito", CREDIT: "Crédito", TRANSFER: "Transferencia", BONO: "Bono", OTHER: "Otro", ONLINE: "Pago en línea", EXTERNAL_CARD: "Máquina externa" };
const KIND_LABEL: Record<Movement["kind"], string> = { PAYMENT: "Cobro", EXPENSE: "Gasto", WITHDRAWAL: "Retiro", INCOME: "Ingreso", REFUND: "Devolución" };
const DENOMINATIONS = [20000, 10000, 5000, 2000, 1000, 500, 100, 50, 10];
const timeFmt = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" });
const dateTimeFmt = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" });
const hhmm = (iso: string) => timeFmt.format(new Date(iso));
/** Lo contado puede quedar en negativo: si se devolvió por transferencia más de lo que entró. */
const countedValue = (v: string) => (v.startsWith("-") ? -1 : 1) * num(v);
const num = (v: string) => Number(v.replace(/[^0-9]/g, "")) || 0;

async function call<T>(url: string, json?: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string; code?: string }> {
  try {
    const res = await fetch(url, json !== undefined ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(json) } : { cache: "no-store" });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.ok) return { ok: false, error: body?.error ?? "No se pudo completar. Prueba de nuevo.", code: body?.code };
    return { ok: true, data: body.data as T };
  } catch {
    return { ok: false, error: "Sin conexión. Revisa tu internet y prueba de nuevo." };
  }
}

const ErrorText = ({ children }: { children: React.ReactNode }) => (children ? <p role="alert" className="rounded-xl border border-[#e5484d]/30 bg-[var(--err-bg)] px-4 py-3 text-sm text-[var(--err-text)]">{children}</p> : null);

/** Campos de autorización del Administrador (aparecen solo cuando el servidor los pide). */
function AuthFields({ value, onChange }: { value: { email: string; password: string }; onChange: (v: { email: string; password: string }) => void }) {
  return (
    <fieldset className="flex flex-col gap-3 rounded-[16px] border border-[#e8a020]/40 bg-[var(--warn-bg)] p-4">
      <legend className="sr-only">Autorización del Administrador</legend>
      <b className="text-sm font-semibold text-[var(--warn-text)]">Esta acción la autoriza un Administrador</b>
      <Input type="email" autoComplete="off" value={value.email} onChange={(e) => onChange({ ...value, email: e.target.value })} placeholder="Correo del Administrador" aria-label="Correo del Administrador" />
      <Input type="password" autoComplete="new-password" value={value.password} onChange={(e) => onChange({ ...value, password: e.target.value })} placeholder="Contraseña del Administrador" aria-label="Contraseña del Administrador" />
    </fieldset>
  );
}

/**
 * Caja: abrir con monto inicial, cobrar (ítems, pago mixto, POS), sacar dinero, anulaciones y devoluciones con
 * autorización, deudas, reportes y un solo cierre: terminó el día o sigue otra persona. Lo de administración va en «Administrar».
 */
export default function CajaTurno() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [debts, setDebts] = useState<Debt[]>([]);
  const [budgets, setBudgets] = useState<PendingBudget[]>([]);
  const [chargingBudget, setChargingBudget] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("cobrar");
  const [sale, setSale] = useState<SalePrefill | null>(null);
  const [panel, setPanel] = useState<null | "entry" | "close">(null);
  const [closedReport, setClosedReport] = useState<Overview | null>(null);
  const [action, setAction] = useState<null | { kind: "void" | "refund"; saleId: string; label: string; amount: number }>(null);

  const load = useCallback(async () => {
    const [o, c, d, b] = await Promise.all([call<Overview>("/api/caja/turno"), call<Catalog>("/api/caja/catalogo"), call<Debt[]>("/api/caja/deudas"), call<PendingBudget[]>("/api/caja/presupuestos")]);
    if (!o.ok) return setError(o.error);
    setError(null);
    setOverview(o.data);
    if (c.ok) setCatalog(c.data);
    if (d.ok) setDebts(d.data);
    if (b.ok) setBudgets(b.data);
  }, []);
  useEffect(() => void load(), [load]);
  useClinicEvents(["cash", "pos", "appointments", "waiting-room"], () => void load(), 30_000);

  const shift = overview?.shift ?? null;
  const afterChange = () => {
    void load();
    refreshShell();
  };

  if (error && !overview) return <View label="Caja"><PageHead title="Caja" /><Notice tone="err">{error} <button type="button" className="font-semibold underline" onClick={() => void load()}>Reintentar</button></Notice></View>;
  if (!overview) return <View label="Caja"><PageHead title="Caja" /><Loading shape="cards" /></View>;

  if (closedReport?.shift) return <CloseReport data={closedReport} onBack={() => { setClosedReport(null); void load(); }} />;

  // Sin caja abierta, «Cobrar» espera: al abrirla aparece el cobro.
  if (!shift) return <OpenShift overview={overview} onOpened={afterChange} />;

  const cash = overview.expected?.CASH ?? 0;
  const tabs: Array<{ id: Tab; label: string; count?: number }> = [
    { id: "cobrar", label: "Por cobrar hoy", count: catalog?.pending.length ?? 0 },
    { id: "movimientos", label: "Movimientos", count: overview.movements?.length ?? 0 },
    { id: "deudas", label: "Deudas", count: debts.length },
    { id: "presupuestos", label: "Presupuestos", count: budgets.length },
    { id: "reportes", label: "Reportes" },
    ...(tab === "terminales" ? [{ id: "terminales" as const, label: "Máquinas de tarjeta" }] : []),
  ];

  return (
    <View label="Caja">
      <PageHead
        tag={`${shift.registerName} · abierta a las ${hhmm(shift.openedAt)} · a cargo de ${shift.holderName}`}
        title="Caja"
        accent="abierta"
        lead="Cobra, saca dinero y cierra al terminar. Todo queda guardado con quién y cuándo."
        actions={
          <>
            <button type="button" className={btnClass("primary")} onClick={() => setSale({})}><Plus className="h-4 w-4" />Cobrar</button>
            <button type="button" className={btnClass("quiet")} onClick={() => setPanel("entry")}><ArrowUpRight className="h-4 w-4" />Sacar dinero</button>
            <button type="button" className={btnClass("navy")} onClick={() => setPanel("close")}><Lock className="h-4 w-4" />Cerrar caja</button>
            {catalog?.isAdmin ? (
              <MoreMenu
                label="Administrar"
                items={[
                  { label: "Gastos", description: "Lo que paga la clínica: arriendo, insumos, cuentas", icon: Receipt, href: "/caja/gastos" },
                  { label: "Entradas y salidas", description: "Todo el dinero que entró y salió, y lo que viene", icon: Wallet, href: "/caja/flujo" },
                  { label: "Historial de caja", description: "Un día a la vez: qué entró y cómo se cerró", icon: History, href: "/caja/historial" },
                  { label: "Pagos por internet", description: "Lo que pagaron los pacientes en línea", icon: Globe, href: "/caja/en-linea" },
                  { label: "Comparar con el banco", description: "Revisa que lo cobrado llegó a tu cuenta", icon: Scale, href: "/caja/conciliacion" },
                  { label: "Máquinas de tarjeta", description: "Agrega y prueba las máquinas para cobrar", icon: MonitorSmartphone, onClick: () => setTab("terminales") },
                ]}
              />
            ) : null}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Efectivo en caja" value={formatCLP(cash)} hint={`Parte con ${formatCLP(shift.openingAmount)}`} icon={Banknote} highlight />
        <Stat label="Cobrado en el turno" value={formatCLP(overview.totals?.income ?? 0)} hint={`${overview.totals?.sales ?? 0} ${overview.totals?.sales === 1 ? "cobro" : "cobros"}`} icon={Wallet} />
        <Stat label="Salió de la caja" value={formatCLP(overview.totals?.expense ?? 0)} icon={ArrowUpRight} />
        <Stat label="Por cobrar hoy" value={catalog?.pending.length ?? 0} hint={debts.length ? `${debts.length} con deuda` : "Sin deudas"} icon={Receipt} />
      </div>

      <Segmented label="Sección de caja" value={tab} onChange={setTab} items={tabs} />

      {tab === "cobrar" ? (
        <div className={zs.card}>
          {!catalog?.pending.length ? (
            <EmptyState title="Nada pendiente por cobrar">Cuando un paciente llegue o empiece su hora, aparece aquí. También puedes hacer un cobro suelto con «Cobrar».</EmptyState>
          ) : (
            <ul className="flex flex-col">
              {catalog.pending.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 border-b border-[rgba(13,27,42,.07)] py-3 last:border-0">
                  <span className="w-14 shrink-0 font-display text-[15px] font-bold tabular-nums text-slate-900">{hhmm(p.startAt)}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium text-slate-900">{p.patientName}</span><span className="block truncate text-[13px] text-slate-500">{p.doctorName}</span></span>
                  <button type="button" className={btnClass("primary", "sm")} onClick={() => setSale({ appointmentId: p.id, patientId: p.patientId, patientName: p.patientName, doctorId: p.doctorId })}><Wallet className="h-4 w-4" />Cobrar</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {tab === "movimientos" ? (
        <div className={zs.card}>
          {!overview.movements?.length ? (
            <EmptyState title="Todavía no hay movimientos en este turno" />
          ) : (
            <ul className="flex flex-col">
              {overview.movements.map((m) => (
                <li key={`${m.kind}-${m.id}`} className={`flex flex-wrap items-center gap-3 border-b border-[rgba(13,27,42,.07)] py-3 last:border-0 ${m.voided ? "opacity-55" : ""}`}>
                  <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${m.amount < 0 ? "bg-[var(--err-bg)] text-[#b91c1c]" : "bg-[var(--ok-bg)] text-accent-deep"}`}>{m.amount < 0 ? <ArrowUpRight className="h-4 w-4" /> : <ArrowDownRight className="h-4 w-4" />}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate font-medium text-slate-900 ${m.voided ? "line-through" : ""}`}>{m.label}</span>
                    <span className="block truncate text-[13px] text-slate-500">{hhmm(m.at)} · {KIND_LABEL[m.kind]} · {METHOD_LABEL[m.method] ?? m.method}{m.by ? ` · ${m.by}` : ""}</span>
                  </span>
                  {m.voided ? <StatusPill tone="off">Anulado</StatusPill> : null}
                  <b className={`shrink-0 font-display tabular-nums ${m.amount < 0 ? "text-[#b91c1c]" : "text-slate-900"}`}>{formatCLP(m.amount)}</b>
                  {m.kind === "PAYMENT" && !m.voided && m.saleId ? (
                    <span className="flex shrink-0 gap-1.5">
                      <button type="button" className={btnClass("quiet", "sm", "!h-8 !px-3 !text-[13px]")} onClick={() => setAction({ kind: "refund", saleId: m.saleId!, label: m.label, amount: m.amount })}><RotateCcw className="h-3.5 w-3.5" />Devolver</button>
                      <button type="button" className={btnClass("danger", "sm", "!h-8 !px-3 !text-[13px]")} onClick={() => setAction({ kind: "void", saleId: m.saleId!, label: m.label, amount: m.amount })}><Ban className="h-3.5 w-3.5" />Anular</button>
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {tab === "deudas" ? (
        <div className={zs.card}>
          {!debts.length ? (
            <EmptyState title="Nadie debe nada">Cuando un paciente paga solo una parte, el saldo aparece aquí y en su ficha.</EmptyState>
          ) : (
            <ul className="flex flex-col">
              {debts.map((d) => (
                <li key={d.saleId} className="flex flex-wrap items-center gap-3 border-b border-[rgba(13,27,42,.07)] py-3 last:border-0">
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium text-slate-900">{d.patientName}</span><span className="block truncate text-[13px] text-slate-500">Cobro N.º {d.number} · total {formatCLP(d.total)}{d.phone ? ` · ${d.phone}` : ""}</span></span>
                  <StatusPill tone={d.days > 30 ? "err" : d.days > 7 ? "warn" : "info"}>{d.days === 0 ? "De hoy" : `Hace ${d.days} ${d.days === 1 ? "día" : "días"}`}</StatusPill>
                  <b className="shrink-0 font-display tabular-nums text-[#8a5a0b]">{formatCLP(d.balance)}</b>
                  <button type="button" className={btnClass("primary", "sm")} onClick={() => setSale({ saleId: d.saleId })}><Wallet className="h-4 w-4" />Cobrar</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {tab === "presupuestos" ? (
        <div className={zs.card}>
          {!budgets.length ? (
            <EmptyState title="Nada pendiente por presupuesto">Cuando un paciente acepta un presupuesto, sus etapas por cobrar aparecen aquí.</EmptyState>
          ) : (
            <ul className="flex flex-col">
              {budgets.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center gap-3 border-b border-[rgba(13,27,42,.07)] py-3 last:border-0">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-slate-900">{b.patientName}</span>
                    <span className="block truncate text-[13px] text-slate-500">Presupuesto N.º {b.number} · {b.title} · aceptado {formatCLP(b.acceptedTotal)}</span>
                    <span className="block truncate text-[13px] text-slate-500">{b.items.map((i) => `${i.stage ? `${i.stage}: ` : ""}${i.description} ${formatCLP(i.pending)}`).join(" · ")}</span>
                  </span>
                  <b className="shrink-0 font-display tabular-nums text-[#8a5a0b]">{formatCLP(b.pending)}</b>
                  <button
                    type="button"
                    disabled={chargingBudget === b.id}
                    className={btnClass("primary", "sm")}
                    onClick={async () => {
                      setChargingBudget(b.id);
                      const r = await call<{ saleId: string }>(`/api/budgets/${b.id}/charge`, {});
                      setChargingBudget(null);
                      if (!r.ok) return toast(r.error, { icon: "close" });
                      setSale({ saleId: r.data.saleId });
                      void load();
                    }}
                  >
                    <Wallet className="h-4 w-4" />Cobrar
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {tab === "reportes" ? <Reports /> : null}
      {tab === "terminales" && catalog ? <Terminals catalog={catalog} registers={overview.registers} onChange={() => void load()} /> : null}

      <OpenFromLink onOpen={() => setSale({})} />
      <SalePanel open={Boolean(sale)} prefill={sale} onClose={() => setSale(null)} onDone={afterChange} />
      <EntryPanel open={panel === "entry"} categories={catalog?.categories ?? []} cash={cash} onClose={() => setPanel(null)} onDone={afterChange} />
      <ClosePanel open={panel === "close"} cashiers={catalog?.cashiers ?? []} onHandedOver={() => { afterChange(); setPanel(null); }} shiftId={shift.id} expected={overview.expected ?? {}} pending={catalog?.pending.length ?? 0} onClose={() => setPanel(null)} onClosed={async () => { setPanel(null); const r = await call<Overview>(`/api/caja/turno?id=${shift.id}`); if (r.ok) setClosedReport(r.data); refreshShell(); }} />
      <SaleActionPanel action={action} onClose={() => setAction(null)} onDone={afterChange} />
    </View>
  );
}

// ---------------------------------------------------------------------------

function OpenShift({ overview, onOpened }: { overview: Overview; onOpened: () => void }) {
  const free = overview.registers.filter((r) => !r.openShift);
  const [registerId, setRegisterId] = useState(free[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    if (!registerId) return setError("Elige la caja.");
    setSaving(true);
    const res = await call("/api/caja/turno", { action: "open", registerId, openingAmount: num(amount) });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    toast("Caja abierta");
    onOpened();
  };
  return (
    <View label="Caja">
      <PageHead title="Caja" accent="cerrada" lead="Para cobrar o sacar dinero, abre la caja con el efectivo con el que partes." actions={<a className={btnClass("quiet")} href="/caja/historial"><History className="h-4 w-4" />Historial</a>} />
      <div className={`${zs.card} max-w-xl`}>
        <div className="flex flex-col gap-5">
          <div className="flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-accent/25 to-accent-2/25 text-accent-deep"><Unlock className="h-5 w-5" /></span><div><b className="block font-display text-lg font-bold text-slate-900">Abrir caja</b><span className="text-sm text-slate-500">Queda a tu nombre hasta que la cierres o la traspases.</span></div></div>
          {free.length ? (
            <>
              {overview.registers.length > 1 ? <Field label="Caja"><Select value={registerId} onChange={setRegisterId} options={free.map((r) => ({ value: r.id, label: r.name }))} ariaLabel="Caja" /></Field> : null}
              <Field label="Monto inicial en efectivo" hint="Lo que hay en la caja antes del primer cobro. Si parte vacía, deja 0."><Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} placeholder="0" autoFocus /></Field>
              <ErrorText>{error}</ErrorText>
              <Button size="lg" icon={Unlock} loading={saving} onClick={() => void open()}>Abrir caja con {formatCLP(num(amount))}</Button>
            </>
          ) : (
            <Notice>Todas las cajas de la sede ya están abiertas por otra persona. Pídele que te la entregue desde «Cerrar caja».</Notice>
          )}
        </div>
      </div>
    </View>
  );
}

function EntryPanel({ open, categories, cash, onClose, onDone }: { open: boolean; categories: Array<{ id: string; name: string }>; cash: number; onClose: () => void; onDone: () => void }) {
  const [type, setType] = useState<"EXPENSE" | "WITHDRAWAL" | "INCOME">("EXPENSE");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setType("EXPENSE"); setAmount(""); setDescription(""); setCategoryId(""); setError(null); } }, [open]);
  const save = async () => {
    if (num(amount) <= 0) return setError("Escribe el monto.");
    if (!description.trim()) return setError(type === "INCOME" ? "Escribe de dónde viene." : "Escribe en qué se usó.");
    setSaving(true);
    const res = await call("/api/caja/egresos", { type, amount: num(amount), description: description.trim(), categoryId: type === "EXPENSE" && categoryId ? categoryId : null, method: "CASH" });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    toast(type === "EXPENSE" ? "Gasto anotado" : type === "WITHDRAWAL" ? "Retiro anotado" : "Entrada anotada");
    onDone();
    onClose();
  };
  return (
    <SidePanel open={open} onClose={onClose} title="Sacar dinero" description={`En la caja hay ${formatCLP(cash)} en efectivo.`} width={460} footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button loading={saving} onClick={() => void save()}>{type === "INCOME" ? "Agregar" : "Sacar"} {amount ? formatCLP(num(amount)) : ""}</Button></>}>
      <div className="flex flex-col gap-5">
        <Field label="Para qué"><Select value={type} onChange={(v) => setType(v as typeof type)} ariaLabel="Qué es" options={[{ value: "EXPENSE", label: "Pagar un gasto" }, { value: "WITHDRAWAL", label: "Retirar efectivo, por ejemplo para el banco" }, { value: "INCOME", label: "Al revés: agregar efectivo a la caja" }]} /></Field>
        {type === "EXPENSE" ? <Field label="Categoría" optional><Select value={categoryId} onChange={setCategoryId} ariaLabel="Categoría" options={[{ value: "", label: "Sin categoría" }, ...categories.map((c) => ({ value: c.id, label: c.name }))]} /></Field> : null}
        <Field label="Monto"><Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} placeholder="0" /></Field>
        <Field label={type === "INCOME" ? "De dónde viene" : "En qué se usó"}><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={type === "WITHDRAWAL" ? "Depósito en el banco" : "Ej.: artículos de aseo"} /></Field>
        <ErrorText>{error}</ErrorText>
      </div>
    </SidePanel>
  );
}

/** «Sigue otra persona»: la caja queda abierta y cambia quién responde por ella. */
function NextPerson({ shiftId, cashiers, expectedCash, onDone }: { shiftId: string; cashiers: Array<{ id: string; name: string }>; expectedCash: number; onDone: () => void }) {
  const [to, setTo] = useState("");
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!to) return setError("Elige a quién le entregas la caja.");
    if (counted === "") return setError("Cuenta el efectivo y escríbelo.");
    setSaving(true);
    const res = await call("/api/caja/turno", { action: "handover", shiftId, toUserId: to, countedCash: num(counted), note: note.trim() || null });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    toast("Caja entregada");
    onDone();
  };
  const diff = counted === "" ? 0 : num(counted) - expectedCash;
  return (
      <div className="flex flex-col gap-5">
        {cashiers.length ? <Field label="Quién la recibe"><Select value={to} onChange={setTo} ariaLabel="Quién la recibe" placeholder="Elige a la persona" options={cashiers.map((c) => ({ value: c.id, label: c.name }))} /></Field> : <Notice>No hay otra persona con permiso de Caja en esta sede.</Notice>}
        <Field label="Efectivo contado" hint={`Debería haber ${formatCLP(expectedCash)}.`}><Input inputMode="numeric" value={counted} onChange={(e) => setCounted(e.target.value.replace(/\D/g, ""))} placeholder="0" /></Field>
        {counted !== "" && diff !== 0 ? <p className="rounded-xl bg-[var(--warn-bg)] px-4 py-3 text-sm font-medium text-[var(--warn-text)]">{diff < 0 ? `Faltan ${formatCLP(-diff)}` : `Sobran ${formatCLP(diff)}`}. Queda anotado y se avisa al Administrador.</p> : null}
        <Field label="Nota" optional><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <ErrorText>{error}</ErrorText>
        <Button loading={saving} disabled={!cashiers.length} onClick={() => void save()}>Entregar la caja</Button>
      </div>
  );
}

function ClosePanel({ open, shiftId, expected, pending, cashiers, onHandedOver, onClose, onClosed }: { open: boolean; cashiers: Array<{ id: string; name: string }>; onHandedOver: () => void; shiftId: string; expected: Record<string, number>; pending: number; onClose: () => void; onClosed: () => void }) {
  const methods = useMemo(() => Object.keys(expected).sort((a, b) => (a === "CASH" ? -1 : b === "CASH" ? 1 : a.localeCompare(b))), [expected]);
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [bills, setBills] = useState<Record<string, string>>({});
  const [counter, setCounter] = useState(false);
  const [who, setWho] = useState<"nadie" | "otra">("nadie");
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    // Los medios que no son efectivo parten con lo esperado (se confirman contra el comprobante de la máquina o el banco).
    setCounted(Object.fromEntries(methods.map((m) => [m, m === "CASH" ? "" : String(expected[m] ?? 0)])));
    setWho("nadie"); setBills({}); setCounter(false); setComment(""); setError(null);
  }, [open, methods, expected]);
  const billsTotal = DENOMINATIONS.reduce((a, d) => a + d * num(bills[d] ?? ""), 0);
  useEffect(() => { if (counter) setCounted((c) => ({ ...c, CASH: String(billsTotal) })); }, [billsTotal, counter]);
  const rows = methods.map((m) => ({ m, exp: expected[m] ?? 0, cnt: counted[m] === "" || counted[m] === undefined ? null : countedValue(counted[m]) }));
  const hasDiff = rows.some((r) => r.cnt !== null && r.cnt !== r.exp);
  const save = async () => {
    if (rows.some((r) => r.cnt === null)) return setError("Escribe lo contado en cada medio de pago.");
    if (hasDiff && !comment.trim()) return setError("Hay una diferencia: escribe un comentario que la explique.");
    setSaving(true);
    const res = await call("/api/caja/turno", { action: "close", shiftId, counted: Object.fromEntries(rows.map((r) => [r.m, r.cnt])), denominations: counter ? Object.fromEntries(DENOMINATIONS.map((d) => [String(d), num(bills[d] ?? "")])) : null, comment: comment.trim() || null });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    toast("Caja cerrada");
    onClosed();
  };
  return (
    <SidePanel open={open} onClose={onClose} title="Cerrar caja" description="Cuenta lo que hay y compáralo con lo que debería haber." width={520} footer={who === "nadie" ? <><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button icon={Lock} loading={saving} onClick={() => void save()}>Cerrar caja</Button></> : undefined}>
      <div className="mb-5 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Qué pasa con la caja">
        {([["nadie", "Terminó el día", "Se cierra hasta mañana"], ["otra", "Sigue otra persona", "Se la entregas abierta"]] as const).map(([id, title, hint]) => (
          <button key={id} type="button" role="radio" aria-checked={who === id} onClick={() => setWho(id)} className={`rounded-2xl border p-3 text-left ${who === id ? "border-accent-strong bg-accent-soft" : "border-line bg-surface hover:bg-surface-2"}`}>
            <b className="block text-sm font-semibold text-ink">{title}</b>
            <span className="block text-[13px] text-ink-2">{hint}</span>
          </button>
        ))}
      </div>
      {who === "otra" ? <NextPerson shiftId={shiftId} cashiers={cashiers} expectedCash={expected.CASH ?? 0} onDone={onHandedOver} /> : (
      <div className="flex flex-col gap-5">
        {pending ? <Notice>Quedan {pending} {pending === 1 ? "cita de hoy sin cobrar" : "citas de hoy sin cobrar"}. Puedes cerrar igual; seguirán como pendientes.</Notice> : null}
        <div className="flex flex-col gap-3">
          {rows.map((r) => {
            const diff = r.cnt === null ? 0 : r.cnt - r.exp;
            return (
              <div key={r.m} className="zs-glass-inner grid grid-cols-[minmax(0,1fr)_140px] items-center gap-3 rounded-[16px] p-3">
                <div><b className="block text-sm font-semibold text-slate-900">{METHOD_LABEL[r.m] ?? r.m}</b><span className="block text-[13px] text-slate-500">Debería haber {formatCLP(r.exp)}</span>{r.cnt !== null && diff !== 0 ? <span className={`block text-[13px] font-semibold ${diff < 0 ? "text-[#b91c1c]" : "text-[#8a5a0b]"}`}>{diff < 0 ? `Faltan ${formatCLP(-diff)}` : `Sobran ${formatCLP(diff)}`}</span> : null}</div>
                <Input inputMode="numeric" value={counted[r.m] ?? ""} onChange={(e) => setCounted({ ...counted, [r.m]: e.target.value.replace(r.exp < 0 ? /[^\d-]/g : /\D/g, "") })} placeholder="Contado" aria-label={`Contado en ${METHOD_LABEL[r.m] ?? r.m}`} disabled={r.m === "CASH" && counter} />
              </div>
            );
          })}
        </div>
        <label className="flex cursor-pointer items-center gap-3 text-sm text-slate-900"><input type="checkbox" className="h-5 w-5 accent-accent-strong" checked={counter} onChange={(e) => setCounter(e.target.checked)} />Contar billetes y monedas</label>
        {counter ? (
          <div className="grid grid-cols-3 gap-2">
            {DENOMINATIONS.map((d) => (
              <label key={d} className="flex items-center gap-2 text-[13px] text-slate-600"><span className="w-16 text-right tabular-nums">{formatCLP(d)}</span><Input inputMode="numeric" value={bills[d] ?? ""} onChange={(e) => setBills({ ...bills, [d]: e.target.value.replace(/\D/g, "") })} placeholder="0" aria-label={`Cantidad de ${formatCLP(d)}`} /></label>
            ))}
          </div>
        ) : null}
        <Field label="Comentario" optional={!hasDiff} hint={hasDiff ? "Obligatorio: explica la diferencia." : undefined}><Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
        <ErrorText>{error}</ErrorText>
      </div>
      )}
    </SidePanel>
  );
}

function SaleActionPanel({ action, onClose, onDone }: { action: null | { kind: "void" | "refund"; saleId: string; label: string; amount: number }; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [amount, setAmount] = useState("");
  const [needAuth, setNeedAuth] = useState(false);
  const [auth, setAuth] = useState({ email: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (action) { setReason(""); setAmount(String(action.amount)); setNeedAuth(false); setAuth({ email: "", password: "" }); setError(null); } }, [action]);
  if (!action) return <SidePanel open={false} onClose={onClose} title="">{null}</SidePanel>;
  const isVoid = action.kind === "void";
  const save = async () => {
    if (!reason.trim()) return setError("Escribe el motivo.");
    if (!isVoid && num(amount) <= 0) return setError("Escribe el monto a devolver.");
    setSaving(true);
    const authorization = needAuth ? { email: auth.email.trim(), password: auth.password } : null;
    const res = await call(`/api/caja/ventas/${action.saleId}`, isVoid ? { action: "void", reason: reason.trim(), authorization } : { action: "refund", amount: num(amount), method: "CASH", reason: reason.trim(), authorization });
    setSaving(false);
    if (!res.ok) {
      if (res.code === "AUTH_REQUIRED") setNeedAuth(true);
      return setError(res.error);
    }
    toast(isVoid ? "Cobro anulado" : "Devolución registrada");
    onDone();
    onClose();
  };
  return (
    <SidePanel open onClose={onClose} title={isVoid ? "Anular cobro" : "Devolver dinero"} description={action.label} width={460} footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="danger" loading={saving} onClick={() => void save()}>{isVoid ? "Anular cobro" : `Devolver ${formatCLP(num(amount))}`}</Button></>}>
      <div className="flex flex-col gap-5">
        <Notice>{isVoid ? "El cobro queda en el historial como anulado; nada se borra. La cita vuelve a quedar por cobrar." : "La devolución sale del efectivo de la caja y queda ligada al cobro original."}</Notice>
        {!isVoid ? <Field label="Monto a devolver"><Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} /></Field> : null}
        <Field label="Motivo"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={isVoid ? "Ej.: se cobró dos veces" : "Ej.: sesión no realizada"} /></Field>
        {needAuth ? <AuthFields value={auth} onChange={setAuth} /> : null}
        <ErrorText>{error}</ErrorText>
      </div>
    </SidePanel>
  );
}

function CloseReport({ data, onBack }: { data: Overview; onBack: () => void }) {
  const s = data.shift!;
  return (
    <View label="Informe de cierre">
      <PageHead title="Caja" accent="cerrada" lead="Este es el informe del cierre. Puedes imprimirlo o guardarlo como PDF."
        actions={<><button type="button" className={`${btnClass("quiet")} print:hidden`} onClick={() => window.print()}><Printer className="h-4 w-4" />Imprimir o guardar PDF</button><button type="button" className={`${btnClass("primary")} print:hidden`} onClick={onBack}>Listo</button></>} />
      <div className={`${zs.card} max-w-3xl print:border-0 print:shadow-none`}>
        <h2 className="font-display text-xl font-bold text-slate-900">Informe de cierre · {s.registerName}</h2>
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <div><dt className="text-slate-500">Abierta</dt><dd className="font-medium text-slate-900">{dateTimeFmt.format(new Date(s.openedAt))} · {s.openedByName}</dd></div>
          <div><dt className="text-slate-500">Cerrada</dt><dd className="font-medium text-slate-900">{s.closedAt ? dateTimeFmt.format(new Date(s.closedAt)) : ""} · {s.closedByName}</dd></div>
          <div><dt className="text-slate-500">Monto inicial</dt><dd className="font-medium text-slate-900">{formatCLP(s.openingAmount)}</dd></div>
          <div><dt className="text-slate-500">Cobrado / salidas</dt><dd className="font-medium text-slate-900">{formatCLP(data.totals?.income ?? 0)} / {formatCLP(data.totals?.expense ?? 0)}</dd></div>
        </dl>
        <table className="mt-5 w-full text-sm">
          <thead><tr className="border-b border-slate-200 text-left text-[12px] uppercase tracking-wide text-slate-500"><th className="py-2">Medio de pago</th><th className="py-2 text-right">Esperado</th><th className="py-2 text-right">Contado</th><th className="py-2 text-right">Diferencia</th></tr></thead>
          <tbody>
            {(s.counts?.byMethod ?? []).map((c) => (
              <tr key={c.method} className="border-b border-slate-100"><td className="py-2 font-medium text-slate-900">{METHOD_LABEL[c.method] ?? c.method}</td><td className="py-2 text-right tabular-nums">{formatCLP(c.expected)}</td><td className="py-2 text-right tabular-nums">{formatCLP(c.counted)}</td><td className={`py-2 text-right font-semibold tabular-nums ${c.difference < 0 ? "text-[#b91c1c]" : c.difference > 0 ? "text-[#8a5a0b]" : "text-slate-900"}`}>{formatCLP(c.difference)}</td></tr>
            ))}
            <tr><td className="py-2 font-display font-bold text-slate-900">Total</td><td className="py-2 text-right font-bold tabular-nums">{formatCLP(s.expectedTotal ?? 0)}</td><td className="py-2 text-right font-bold tabular-nums">{formatCLP(s.countedTotal ?? 0)}</td><td className="py-2 text-right font-bold tabular-nums">{formatCLP(s.difference ?? 0)}</td></tr>
          </tbody>
        </table>
        {s.closeComment ? <p className="mt-4 rounded-xl bg-[var(--warn-bg)] px-4 py-3 text-sm text-[var(--warn-text)]"><b>Comentario:</b> {s.closeComment}</p> : null}
        <h3 className="mt-6 font-display text-base font-bold text-slate-900">Movimientos ({data.movements?.length ?? 0})</h3>
        <ul className="mt-2 text-[13px]">
          {(data.movements ?? []).map((m) => <li key={`${m.kind}-${m.id}`} className={`flex justify-between gap-3 border-b border-slate-100 py-1.5 ${m.voided ? "line-through opacity-60" : ""}`}><span className="min-w-0 truncate">{hhmm(m.at)} · {KIND_LABEL[m.kind]} · {m.label}</span><span className="shrink-0 tabular-nums">{formatCLP(m.amount)}</span></li>)}
        </ul>
      </div>
    </View>
  );
}

function Reports() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date());
  const monthAgo = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date(Date.now() - 29 * 86400000));
  const [desde, setDesde] = useState(monthAgo);
  const [hasta, setHasta] = useState(today);
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    call<Report>(`/api/caja/reporte?desde=${desde}&hasta=${hasta}`).then((r) => { if (!alive) return; if (r.ok) { setData(r.data); setError(null); } else setError(r.error); });
    return () => { alive = false; };
  }, [desde, hasta]);
  const delta = (cur: number, prev: number) => (prev ? `${cur >= prev ? "+" : ""}${Math.round(((cur - prev) / prev) * 100)} % vs. período anterior` : "Sin período anterior para comparar");
  const max = Math.max(1, ...(data?.byDay.map((d) => d.value) ?? [1]));
  const List = ({ title, rows, label }: { title: string; rows: Array<{ key: string; value: number }>; label?: (k: string) => string }) => (
    <div className={zs.card}><h3 className="mb-3 font-display text-base font-bold text-slate-900">{title}</h3>{rows.length ? <ul className="flex flex-col gap-2">{rows.map((r) => <li key={r.key} className="flex justify-between gap-3 text-sm"><span className="min-w-0 truncate text-slate-700">{label ? label(r.key) : r.key}</span><b className="shrink-0 tabular-nums text-slate-900">{formatCLP(r.value)}</b></li>)}</ul> : <p className="text-sm text-slate-500">Sin datos en estas fechas.</p>}</div>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Desde"><DateField value={desde} max={hasta} onChange={(v) => v && setDesde(v)} allowClear={false} /></Field>
        <Field label="Hasta"><DateField value={hasta} min={desde} max={today} onChange={(v) => v && setHasta(v)} allowClear={false} /></Field>
        <a className={btnClass("quiet")} href={`/api/caja/reporte?desde=${desde}&hasta=${hasta}&formato=csv`}><Download className="h-4 w-4" />Exportar a Excel (CSV)</a>
        <button type="button" className={`${btnClass("quiet")} print:hidden`} onClick={() => window.print()}><Printer className="h-4 w-4" />PDF</button>
      </div>
      {error ? <Notice tone="err">{error}</Notice> : !data ? <Loading shape="cards" /> : (
        <>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <Stat label="Cobrado" value={formatCLP(data.totals.collected)} hint={delta(data.totals.collected, data.previous.collected)} icon={Wallet} highlight />
            <Stat label="Ticket promedio" value={formatCLP(data.totals.ticket)} hint={`${data.totals.sales} cobros · ${delta(data.totals.ticket, data.previous.ticket)}`} icon={Receipt} />
            <Stat label="Descuentos otorgados" value={formatCLP(data.totals.discounts)} hint={delta(data.totals.discounts, data.previous.discounts)} icon={ArrowDownRight} />
            <Stat label="Anulaciones y devoluciones" value={`${data.totals.voids} · ${formatCLP(data.totals.refunded)}`} hint={`Antes: ${data.previous.voids} · ${formatCLP(data.previous.refunded)}`} icon={Ban} />
          </div>
          <div className={zs.card}>
            <h3 className="mb-4 font-display text-base font-bold text-slate-900">Cobrado por día</h3>
            {data.byDay.length ? (
              <div className="flex h-40 items-end gap-1.5" role="img" aria-label="Cobrado por día">
                {data.byDay.map((d) => <div key={d.key} className="group relative flex-1" title={`${d.key}: ${formatCLP(d.value)}`}><div className="w-full rounded-t-md bg-gradient-to-t from-accent-strong to-accent" style={{ height: `${Math.max(4, (d.value / max) * 160)}px` }} /><span className="mt-1 block truncate text-center text-[10px] text-slate-500">{d.key.slice(8)}</span></div>)}
              </div>
            ) : <p className="text-sm text-slate-500">Sin cobros en estas fechas.</p>}
          </div>
          <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
            <List title="Por medio de pago" rows={data.byMethod} label={(k) => METHOD_LABEL[k] ?? k} />
            <List title="Por profesional" rows={data.byDoctor} />
            <List title="Comisiones" rows={data.commissions} />
            <List title="Prestaciones más vendidas" rows={data.topItems} />
          </div>
        </>
      )}
    </div>
  );
}

function Terminals({ catalog, registers, onChange }: { catalog: Catalog; registers: Overview["registers"]; onChange: () => void }) {
  const [name, setName] = useState("");
  const [pid, setPid] = useState("");
  const [registerId, setRegisterId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<Record<string, string>>({});
  const t = catalog.terminals;
  const add = async () => {
    const res = await call("/api/pos/terminales", { action: "save", name: name.trim(), providerTerminalId: pid.trim(), registerId: registerId || null });
    if (!res.ok) return setError(res.error);
    setName(""); setPid(""); setError(null); toast("Terminal agregado"); onChange();
  };
  const test = async (id: string) => {
    setStatus((s) => ({ ...s, [id]: "…" }));
    const res = await call<{ status: string }>("/api/pos/terminales", { action: "test", id });
    setStatus((s) => ({ ...s, [id]: res.ok ? res.data.status : "UNKNOWN" }));
  };
  const setDefault = async (id: string | null) => { await call("/api/pos/terminales", { action: "default", id }); toast(id ? "Es tu terminal por defecto" : "Sin terminal por defecto"); onChange(); };
  const label = (s: string | null | undefined) => (s === "ONLINE" ? "En línea" : s === "OFFLINE" ? "Desconectado" : s === "…" ? "Probando…" : "Sin probar");
  return (
    <div className="flex flex-col gap-4">
      {t.mode === "simulado" ? <Notice>Las máquinas están en <b>modo de prueba (simulado)</b>: sirven para practicar el flujo, pero no cobran de verdad. Falta conectar el proveedor real.</Notice> : null}
      <div className={zs.card}>
        {!t.items.length ? <EmptyState title="Todavía no hay máquinas POS">{catalog.isAdmin ? "Agrega la primera abajo con su ID o serial." : "Pídele al Administrador que las agregue."}</EmptyState> : (
          <ul className="flex flex-col">
            {t.items.map((x) => {
              const st = status[x.id] ?? x.lastStatus;
              return (
                <li key={x.id} className="flex flex-wrap items-center gap-3 border-b border-[rgba(13,27,42,.07)] py-3 last:border-0">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-accent/25 to-accent-2/25 text-accent-deep"><MonitorSmartphone className="h-[18px] w-[18px]" /></span>
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium text-slate-900">{x.name}{t.defaultTerminalId === x.id ? " · tu terminal" : ""}</span><span className="block truncate text-[13px] text-slate-500">ID {x.providerTerminalId}{x.registerName ? ` · ${x.registerName}` : ""}</span></span>
                  <StatusPill tone={st === "ONLINE" ? "ok" : st === "OFFLINE" ? "err" : "off"}>{label(st)}</StatusPill>
                  <button type="button" className={btnClass("quiet", "sm")} onClick={() => void test(x.id)}>Probar conexión</button>
                  <button type="button" className={btnClass("quiet", "sm")} onClick={() => void setDefault(t.defaultTerminalId === x.id ? null : x.id)}>{t.defaultTerminalId === x.id ? "Quitar como mío" : "Usar como mío"}</button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {catalog.isAdmin ? (
        <div className={`${zs.card} max-w-2xl`}>
          <h3 className="mb-3 font-display text-base font-bold text-slate-900">Agregar máquina</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nombre"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="POS recepción" /></Field>
            <Field label="ID o serial del proveedor"><Input value={pid} onChange={(e) => setPid(e.target.value)} /></Field>
            <Field label="Caja" optional><Select value={registerId} onChange={setRegisterId} ariaLabel="Caja" options={[{ value: "", label: "Sin caja fija" }, ...registers.map((r) => ({ value: r.id, label: r.name }))]} /></Field>
          </div>
          <div className="mt-3 flex flex-col gap-3"><ErrorText>{error}</ErrorText><Button className="self-start" icon={Plus} onClick={() => void add()} disabled={!name.trim() || !pid.trim()}>Agregar máquina</Button></div>
        </div>
      ) : null}
    </div>
  );
}
