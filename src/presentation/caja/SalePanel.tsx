"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Banknote, CreditCard, Landmark, Loader2, MonitorSmartphone, Plus, Search, ShieldCheck, Ticket, Trash2, WalletCards, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button, Field, Input, Select, SidePanel, SuccessCheck, formatCLP } from "@/presentation/ui";
import { refreshShell } from "@/presentation/shell/useShell";
import { useClinicEvents } from "@/presentation/recepcion/useClinicEvents";
import { chileDateString } from "@/lib/chileTime";
import { pickTariff, saleCoverage, type TariffLike } from "@/lib/agreements/coverage";

export type SalePrefill = {
  /** Cobro que ya existe (abono o pago de una deuda). */
  saleId?: string;
  appointmentId?: string | null;
  patientId?: string | null;
  patientName?: string | null;
  doctorId?: string | null;
  treatmentId?: string | null;
};

type Treatment = { id: string; name: string; price: number };
type Catalog = {
  treatments: Treatment[];
  presets: Array<{ id: string; name: string; kind: "PERCENT" | "AMOUNT"; value: number; reason: string }>;
  terminals: { mode: string; defaultTerminalId: string | null; items: Array<{ id: string; name: string }> };
  externalMachines?: Array<{ id: string; name: string }>;
  doctors: Array<{ id: string; name: string }>;
};
type ItemRow = { key: number; treatmentId: string; description: string; quantity: string; unitPrice: string };
type MethodKey = "CASH" | "DEBIT" | "CREDIT" | "TRANSFER" | "BONO" | "OTHER" | "POS" | "EXTERNAL_CARD";
type PayRow = { key: number; method: MethodKey; amount: string; received: string; reference: string; terminalId: string; machine?: string; authCode?: string; last4?: string };
type PosTx = { id: string; status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" | "TIMEOUT" | "ERROR" | "REVERSED"; message: string | null; amount: number; authCode: string | null; last4: string | null; cardType: string | null };
type ExistingSale = { id: string; number: number; total: number; balance: number; patientName: string | null };
type CheckoutAgreement = { id: string; name: string; kind: string; memberNumber: string | null; tariffs: TariffLike[] };

const METHODS: Array<{ id: MethodKey; label: string; icon: LucideIcon }> = [
  { id: "CASH", label: "Efectivo", icon: Banknote },
  { id: "POS", label: "Máquina (POS)", icon: MonitorSmartphone },
  { id: "DEBIT", label: "Débito", icon: WalletCards },
  { id: "CREDIT", label: "Crédito", icon: CreditCard },
  { id: "TRANSFER", label: "Transferencia", icon: Landmark },
  { id: "BONO", label: "Bono", icon: Ticket },
  { id: "EXTERNAL_CARD", label: "Máquina externa", icon: CreditCard },
];
const num = (v: string) => Number(v.replace(/\./g, "").replace(/[^0-9]/g, "")) || 0;
const uuid = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
let seq = 1;

async function call<T>(url: string, init?: { method?: string; json?: unknown }): Promise<{ ok: true; data: T } | { ok: false; error: string; code?: string }> {
  try {
    const res = await fetch(url, { method: init?.method ?? "GET", headers: init?.json !== undefined ? { "Content-Type": "application/json" } : undefined, body: init?.json !== undefined ? JSON.stringify(init.json) : undefined, cache: "no-store" });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) return { ok: false, error: json?.error ?? "No se pudo completar. Prueba de nuevo.", code: json?.code };
    return { ok: true, data: json.data as T };
  } catch {
    return { ok: false, error: "Sin conexión. Revisa tu internet y prueba de nuevo." };
  }
}

/**
 * Cobrar: varios ítems del catálogo, descuento con motivo, pago mixto (efectivo con vuelto,
 * transferencia, bono, tarjeta en la máquina), abonos que dejan deuda y autorización del
 * Administrador cuando el descuento supera el tope. Sirve también para pagar una deuda (saleId).
 */
export default function SalePanel({ open, prefill, onClose, onDone }: { open: boolean; prefill: SalePrefill | null; onClose: () => void; onDone?: () => void }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [noShift, setNoShift] = useState(false);
  const [existing, setExisting] = useState<ExistingSale | null>(null);
  const [patient, setPatient] = useState<{ id: string; name: string } | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Array<{ id: string; firstName: string; lastName: string; run: string }> | null>(null);
  const [items, setItems] = useState<ItemRow[]>([]);
  const [discountOn, setDiscountOn] = useState(false);
  const [discount, setDiscount] = useState({ kind: "PERCENT" as "PERCENT" | "AMOUNT", value: "", reason: "", presetId: "" });
  const [pays, setPays] = useState<PayRow[]>([]);
  const [needAuth, setNeedAuth] = useState(false);
  const [auth, setAuth] = useState({ email: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pos, setPos] = useState<{ tx: PosTx; terminalId: string; saleId: string } | null>(null);
  const [done, setDone] = useState<{ change: number; balance: number; number: number; agreement?: { name: string; amount: number } | null } | null>(null);
  // GC05: convenios vigentes del paciente y el elegido para este cobro.
  const [agreements, setAgreements] = useState<CheckoutAgreement[]>([]);
  const [agreementId, setAgreementId] = useState("");
  const posKey = useRef<string>("");
  const searchTimer = useRef<number | undefined>(undefined);

  const reset = useCallback(() => {
    setExisting(null);
    setPatient(prefill?.patientId ? { id: prefill.patientId, name: prefill.patientName ?? "Paciente" } : null);
    setQuery("");
    setHits(null);
    setDiscountOn(false);
    setDiscount({ kind: "PERCENT", value: "", reason: "", presetId: "" });
    setNeedAuth(false);
    setAuth({ email: "", password: "" });
    setError(null);
    setSaving(false);
    setPos(null);
    setDone(null);
    posKey.current = "";
  }, [prefill]);

  useEffect(() => {
    if (!open) return;
    reset();
    let alive = true;
    (async () => {
      const [cat, shift] = await Promise.all([call<Catalog>("/api/caja/catalogo"), call<{ shift: unknown }>("/api/caja/turno")]);
      if (!alive) return;
      if (!cat.ok) return setLoadError(cat.error);
      setLoadError(null);
      setCatalog(cat.data);
      setNoShift(shift.ok ? !shift.data.shift : false);
      const first = prefill?.treatmentId ? cat.data.treatments.find((t) => t.id === prefill.treatmentId) : null;
      setItems([{ key: seq++, treatmentId: first?.id ?? "", description: first?.name ?? "", quantity: "1", unitPrice: first ? String(first.price) : "" }]);
      setPays([{ key: seq++, method: "CASH", amount: "", received: "", reference: "", terminalId: cat.data.terminals.defaultTerminalId ?? cat.data.terminals.items[0]?.id ?? "" }]);
      if (prefill?.saleId) {
        const sale = await call<ExistingSale>(`/api/caja/ventas/${prefill.saleId}`);
        if (alive && sale.ok) setExisting(sale.data);
        else if (alive && !sale.ok) setLoadError(sale.error);
      }
    })();
    return () => {
      alive = false;
    };
  }, [open, prefill, reset]);

  // --- convenios del paciente (GC05) ---
  const today = chileDateString(new Date());
  useEffect(() => {
    setAgreements([]);
    setAgreementId("");
    if (!open || !patient?.id || prefill?.saleId) return;
    let alive = true;
    void call<{ items: CheckoutAgreement[] }>(`/api/caja/convenios?patientId=${encodeURIComponent(patient.id)}`).then((r) => {
      if (!alive || !r.ok) return;
      setAgreements(r.data.items);
      if (r.data.items.length === 1) setAgreementId(r.data.items[0].id);
    });
    return () => {
      alive = false;
    };
  }, [open, patient?.id, prefill?.saleId]);
  const agreement = agreements.find((a) => a.id === agreementId) ?? null;
  /** Precio que corresponde a una prestación: el del convenio si lo tiene, si no el de lista. */
  const priceFor = useCallback(
    (treatmentId: string, a: CheckoutAgreement | null) => {
      const t = catalog?.treatments.find((x) => x.id === treatmentId);
      const tariff = a && treatmentId ? pickTariff(a.tariffs, treatmentId, today) : null;
      return tariff?.price != null ? tariff.price : (t?.price ?? null);
    },
    [catalog, today],
  );
  // Al elegir o quitar el convenio, las prestaciones toman su precio.
  useEffect(() => {
    setItems((rows) => rows.map((r) => (r.treatmentId ? { ...r, unitPrice: String(priceFor(r.treatmentId, agreement) ?? r.unitPrice) } : r)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agreementId, agreements]);

  // --- totales ---
  const subtotal = items.reduce((a, i) => a + num(i.quantity || "1") * num(i.unitPrice), 0);
  const discountAmount = !discountOn || !num(discount.value) ? 0 : discount.kind === "PERCENT" ? Math.round((subtotal * Math.min(100, num(discount.value))) / 100) : Math.min(subtotal, num(discount.value));
  const coverage = !existing && agreement
    ? saleCoverage(items.map((i) => ({ treatmentId: i.treatmentId || null, listPrice: num(i.unitPrice), quantity: num(i.quantity || "1") })), agreement.tariffs, today, discountAmount)
    : null;
  const total = existing ? existing.balance : coverage ? coverage.patient : Math.max(0, subtotal - discountAmount);
  const paying = pays.reduce((a, p) => a + num(p.amount), 0);
  const remaining = total - paying;
  const cashRow = pays.find((p) => p.method === "CASH" && num(p.received) > 0);
  const change = cashRow ? Math.max(0, num(cashRow.received) - num(cashRow.amount)) : 0;

  // El primer pago toma solo el total mientras no se haya escrito otra cosa.
  const autoAmount = useRef(true);
  useEffect(() => {
    if (autoAmount.current && pays.length === 1) setPays((ps) => (ps.length === 1 ? [{ ...ps[0], amount: total ? String(total) : "" }] : ps));
  }, [total, pays.length]);
  useEffect(() => {
    if (open) autoAmount.current = true;
  }, [open]);

  const setItem = (key: number, patch: Partial<ItemRow>) => setItems((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const setPay = (key: number, patch: Partial<PayRow>) => {
    if (patch.amount !== undefined) autoAmount.current = false;
    setPays((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const addPay = () => {
    autoAmount.current = false;
    setPays((rows) => [...rows, { key: seq++, method: rows.some((r) => r.method === "CASH") ? "TRANSFER" : "CASH", amount: remaining > 0 ? String(remaining) : "", received: "", reference: "", terminalId: catalog?.terminals.defaultTerminalId ?? catalog?.terminals.items[0]?.id ?? "" }]);
  };

  const search = (q: string) => {
    setQuery(q);
    window.clearTimeout(searchTimer.current);
    if (q.trim().length < 2) return setHits(null);
    searchTimer.current = window.setTimeout(async () => {
      const res = await fetch(`/api/patients?q=${encodeURIComponent(q.trim())}&pageSize=5`, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
      setHits(res?.ok ? res.items : []);
    }, 220);
  };

  // --- POS: espera en vivo (eventos de la sede) + consulta de respaldo ---
  const pollPos = useCallback(async () => {
    if (!pos || pos.tx.status !== "PENDING") return;
    const res = await call<PosTx>(`/api/pos/cobros/${pos.tx.id}`);
    if (res.ok) setPos((p) => (p ? { ...p, tx: res.data } : p));
  }, [pos]);
  useClinicEvents(["pos"], () => void pollPos(), 2000);
  useEffect(() => {
    if (!pos || pos.tx.status === "PENDING") return;
    if (pos.tx.status === "APPROVED") void finishAfterPos(pos.saleId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos?.tx.status]);

  const finishAfterPos = async (saleId: string) => {
    const sale = await call<ExistingSale>(`/api/caja/ventas/${saleId}`);
    setPos(null);
    refreshShell();
    onDone?.();
    if (sale.ok) setDone({ change, balance: sale.data.balance, number: sale.data.number });
  };

  const sendPos = async (saleId: string, row: PayRow, fresh = false) => {
    if (fresh || !posKey.current) posKey.current = uuid();
    const res = await call<PosTx>("/api/pos/cobros", { method: "POST", json: { saleId, terminalId: row.terminalId, amount: num(row.amount), idempotencyKey: posKey.current } });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setError(null);
    setPos({ tx: res.data, terminalId: row.terminalId, saleId });
  };

  const validate = (): string | null => {
    if (!existing) {
      if (!items.length || items.some((i) => !(i.treatmentId || i.description.trim()))) return "Elige qué se cobra en cada ítem.";
      if (items.some((i) => num(i.quantity || "1") < 1)) return "La cantidad debe ser 1 o más.";
      if (subtotal <= 0) return "El total debe ser mayor a $0.";
      if (discountOn && num(discount.value) > 0 && !discount.reason.trim()) return "Escribe el motivo del descuento.";
    }
    const coveredAll = !existing && coverage !== null && total === 0;
    if (!coveredAll && (!pays.length || paying <= 0)) return "Escribe cuánto paga el paciente.";
    if (paying > total) return `Los pagos suman ${formatCLP(paying)} y el total es ${formatCLP(total)}.`;
    for (const p of pays) {
      if (num(p.amount) <= 0) return "Cada pago necesita un monto.";
      if (p.method === "CASH" && num(p.received) > 0 && num(p.received) < num(p.amount)) return "Lo recibido en efectivo es menos que el monto.";
      if (p.method === "TRANSFER" && !p.reference.trim()) return "En la transferencia, escribe el número de operación.";
      if (p.method === "POS" && !p.terminalId) return "Elige el terminal de la máquina.";
      if (p.method === "EXTERNAL_CARD" && !p.machine) return "Elige la máquina externa con que se cobró.";
    }
    if (pays.filter((p) => p.method === "POS").length > 1) return "Solo un pago con la máquina por cobro.";
    if (needAuth && (!auth.email.trim() || !auth.password)) return "Falta el correo y la contraseña del Administrador.";
    return null;
  };

  const submit = async () => {
    const problem = validate();
    if (problem) return setError(problem);
    setSaving(true);
    setError(null);
    const direct = pays
      .filter((p) => p.method !== "POS" && num(p.amount) > 0)
      .map((p) => ({
        method: p.method,
        amount: num(p.amount),
        received: p.method === "CASH" && num(p.received) > 0 ? num(p.received) : null,
        reference: p.reference.trim() || null,
        ...(p.method === "EXTERNAL_CARD" ? { externalMachine: p.machine ?? null, authCode: p.authCode?.trim() || null, last4: p.last4?.trim() || null } : {}),
      }));
    const posRow = pays.find((p) => p.method === "POS") ?? null;
    try {
      let saleId = existing?.id ?? "";
      let balance = existing?.balance ?? 0;
      let number = existing?.number ?? 0;
      let covered: { name: string; amount: number } | null = null;
      if (existing) {
        if (direct.length) {
          const res = await call<{ sale: { balance: number; number: number } }>(`/api/caja/ventas/${existing.id}`, { method: "POST", json: { action: "pay", payments: direct } });
          if (!res.ok) return setError(res.error);
          balance = res.data.sale.balance;
        }
      } else {
        const res = await call<{ sale: { id: string; number: number; balance: number; agreementAmount: number } }>("/api/caja/ventas", {
          method: "POST",
          json: {
            patientId: patient?.id ?? null,
            appointmentId: prefill?.appointmentId ?? null,
            doctorId: prefill?.doctorId ?? null,
            items: items.map((i) => ({ treatmentId: i.treatmentId || null, description: i.description.trim() || null, quantity: num(i.quantity || "1"), unitPrice: num(i.unitPrice) })),
            discount: discountOn && num(discount.value) > 0 ? { kind: discount.kind, value: num(discount.value), reason: discount.reason.trim(), presetId: discount.presetId || null } : null,
            payments: direct,
            agreementId: agreement?.id ?? null,
            authorization: needAuth ? { email: auth.email.trim(), password: auth.password } : null,
          },
        });
        if (!res.ok) {
          if (res.code === "AUTH_REQUIRED") setNeedAuth(true);
          if (res.code === "NO_SHIFT") setNoShift(true);
          return setError(res.error);
        }
        saleId = res.data.sale.id;
        balance = res.data.sale.balance;
        number = res.data.sale.number;
        covered = agreement && res.data.sale.agreementAmount > 0 ? { name: agreement.name, amount: res.data.sale.agreementAmount } : null;
        // Desde aquí el cobro existe: si falla la máquina, se sigue pagando este mismo cobro.
        setExisting({ id: saleId, number, total, balance, patientName: patient?.name ?? null });
        setPays((rows) => rows.filter((r) => r.method === "POS"));
      }
      refreshShell();
      onDone?.();
      if (posRow && num(posRow.amount) > 0) return void (await sendPos(saleId, posRow, true));
      setDone({ change, balance, number, agreement: covered });
    } finally {
      setSaving(false);
    }
  };

  const cancelPos = async () => {
    if (!pos) return;
    await call(`/api/pos/cobros/${pos.tx.id}`, { method: "POST", json: { action: "cancel" } });
    setPos(null);
    setError("Dejamos de esperar a la máquina. Elige cómo seguir.");
  };

  const treatmentOptions = useMemo(() => [{ value: "", label: "Otro (escribir)" }, ...(catalog?.treatments ?? []).map((t) => ({ value: t.id, label: t.name, hint: formatCLP(t.price) }))], [catalog]);
  const methodOptions = METHODS.filter((m) => (m.id !== "POS" || (catalog?.terminals.items.length ?? 0) > 0) && (m.id !== "EXTERNAL_CARD" || (catalog?.externalMachines?.length ?? 0) > 0));
  const title = existing ? `Cobro N.º ${existing.number}${existing.patientName ? ` · ${existing.patientName}` : ""}` : patient ? `Cobrar a ${patient.name}` : "Cobrar";
  const posFailed = pos && pos.tx.status !== "PENDING" && pos.tx.status !== "APPROVED";

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      title={title}
      description={done || pos ? undefined : existing ? `Saldo pendiente: ${formatCLP(existing.balance)}` : "Elige qué se cobra y cómo paga. Puedes combinar medios de pago."}
      width={600}
      // Con la máquina de tarjeta cobrando no se puede dejar a medias.
      modal={Boolean(pos) && !done}
      footer={
        done || pos || noShift || loadError || !catalog ? undefined : (
          <>
            <Button variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button onClick={() => void submit()} loading={saving}>
              {paying > 0 && remaining > 0 ? `Registrar abono de ${formatCLP(paying)}` : coverage && total === 0 ? "Registrar (lo cubre el convenio)" : `Cobrar ${formatCLP(paying || total)}`}
            </Button>
          </>
        )
      }
    >
      {loadError ? (
        <p role="alert" className="rounded-xl border border-[#e5484d]/30 bg-[var(--err-bg)] px-4 py-3 text-sm text-[var(--err-text)]">{loadError}</p>
      ) : !catalog ? (
        <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Cargando…</div>
      ) : noShift ? (
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <b className="font-display text-lg font-bold text-slate-900">La caja está cerrada</b>
          <p className="max-w-sm text-sm text-slate-500">Para cobrar, primero abre la caja con su monto inicial.</p>
          <a href="/caja" className="inline-flex h-11 items-center rounded-full bg-accent px-5 font-display text-[15px] font-medium text-on-accent">Ir a abrir la caja</a>
        </div>
      ) : done ? (
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <SuccessCheck play />
          <b className="font-display text-xl font-bold text-slate-900">{done.balance > 0 ? "Abono registrado" : "Cobro registrado"}</b>
          <p className="text-sm text-slate-500">Cobro N.º {done.number}. Ya suma a la caja.</p>
          {done.change > 0 ? <p className="rounded-2xl bg-[var(--ok-bg)] px-5 py-3 font-display text-lg font-bold text-[var(--ok-text)]">Vuelto: {formatCLP(done.change)}</p> : null}
          {done.balance > 0 ? <p className="rounded-2xl bg-[var(--warn-bg)] px-5 py-3 text-sm font-medium text-[var(--warn-text)]">Queda debiendo {formatCLP(done.balance)}. Aparece en Deudas.</p> : null}
          {done.agreement ? <p className="rounded-2xl bg-accent-mist px-5 py-3 text-sm font-medium text-accent-deep">{formatCLP(done.agreement.amount)} quedan por cobrar a {done.agreement.name} (Reportes › Convenios).</p> : null}
          <Button variant="secondary" onClick={onClose}>Cerrar</Button>
        </div>
      ) : pos && !posFailed ? (
        <div className="flex flex-col items-center gap-4 py-12 text-center" role="status" aria-live="polite">
          <span className="relative grid h-20 w-20 place-items-center rounded-full bg-accent-mist text-accent-deep">
            <span className="absolute inset-0 animate-ping rounded-full bg-accent/30" />
            <MonitorSmartphone className="relative h-8 w-8" strokeWidth={1.7} />
          </span>
          <b className="font-display text-xl font-bold text-slate-900">Esperando pago en la máquina…</b>
          <p className="max-w-sm text-sm text-slate-500">Pídele al paciente que acerque o inserte su tarjeta por <strong className="text-slate-900">{formatCLP(pos.tx.amount)}</strong>. No cierres esta ventana.</p>
          <Button variant="secondary" onClick={() => void cancelPos()}>Dejar de esperar</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {posFailed ? (
            <div role="alert" className="rounded-2xl border border-[#e5484d]/30 bg-[var(--err-bg)] p-4">
              <b className="block font-display text-[15px] font-bold text-[var(--err-text)]">
                {pos!.tx.status === "REJECTED" ? "La tarjeta fue rechazada" : pos!.tx.status === "CANCELLED" ? "El pago se canceló en la máquina" : pos!.tx.status === "TIMEOUT" ? "La máquina no respondió a tiempo" : "No pudimos comunicarnos con la máquina"}
              </b>
              <p className="mt-1 text-sm text-[var(--err-text)]">{pos!.tx.message ?? "No se registró ningún pago."}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" onClick={() => { const row = pays.find((p) => p.method === "POS"); if (row) void sendPos(pos!.saleId, row, true); }}>Reintentar</Button>
                <Button size="sm" variant="secondary" onClick={() => { setPos(null); setPays((rows) => rows.map((r) => (r.method === "POS" ? { ...r, method: "CASH" } : r))); }}>Cambiar medio de pago</Button>
              </div>
            </div>
          ) : null}

          {!existing ? (
            <>
              {/* Paciente (opcional: venta libre) */}
              {patient ? (
                <div className="zs-glass-inner flex items-center justify-between gap-3 rounded-[16px] px-4 py-3">
                  <span className="min-w-0"><span className="block text-[12px] text-slate-500">Paciente</span><span className="block truncate font-semibold text-slate-900">{patient.name}</span></span>
                  {!prefill?.appointmentId ? <button type="button" className="grid h-8 w-8 place-items-center rounded-full text-slate-500 hover:bg-white" onClick={() => setPatient(null)} aria-label="Quitar paciente"><X className="h-4 w-4" /></button> : null}
                </div>
              ) : (
                <Field label="Paciente" optional hint="Déjalo vacío para una venta sin paciente (un producto o un certificado).">
                  <div>
                    <Input icon={Search} value={query} onChange={(e) => search(e.target.value)} placeholder="Buscar por nombre o RUT" />
                    {hits ? (
                      <ul className="zs-glass-inner mt-2 overflow-hidden rounded-[16px]">
                        {hits.length ? hits.map((h) => (
                          <li key={h.id}><button type="button" className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-white" onClick={() => { setPatient({ id: h.id, name: `${h.firstName} ${h.lastName}` }); setHits(null); setQuery(""); }}><span className="font-medium text-slate-900">{h.firstName} {h.lastName}</span><span className="text-slate-500">{h.run}</span></button></li>
                        )) : <li className="px-4 py-2.5 text-sm text-slate-500">No encontramos a nadie con ese nombre o RUT.</li>}
                      </ul>
                    ) : null}
                  </div>
                </Field>
              )}

              {/* Convenio del paciente (GC05) */}
              {agreements.length ? (
                <Field label="Convenio" hint={agreement?.memberNumber ? `N.º de afiliado ${agreement.memberNumber}` : "El precio y la cobertura se aplican solos."}>
                  <Select value={agreementId} onChange={setAgreementId} options={[{ value: "", label: "Sin convenio (precio de lista)" }, ...agreements.map((a) => ({ value: a.id, label: a.name }))]} ariaLabel="Convenio" />
                </Field>
              ) : null}

              {/* Ítems */}
              <fieldset className="flex flex-col gap-3">
                <legend className="mb-1 text-sm font-medium text-slate-900">Qué se cobra</legend>
                {items.map((i) => (
                  <div key={i.key} className="zs-glass-inner grid grid-cols-[minmax(0,1fr)_64px_112px_36px] items-end gap-2 rounded-[16px] p-3 max-sm:grid-cols-[minmax(0,1fr)_56px_96px_32px]">
                    <div className="min-w-0">
                      <Select value={i.treatmentId} onChange={(v) => { const t = catalog.treatments.find((x) => x.id === v); setItem(i.key, { treatmentId: v, description: t?.name ?? "", unitPrice: t ? String(priceFor(t.id, agreement) ?? t.price) : i.unitPrice }); }} options={treatmentOptions} ariaLabel="Prestación" placeholder="Elige una prestación" searchable />
                      {!i.treatmentId ? <Input className="mt-2" value={i.description} onChange={(e) => setItem(i.key, { description: e.target.value })} placeholder="Descripción (p. ej. Certificado)" aria-label="Descripción" /> : null}
                    </div>
                    <Input inputMode="numeric" value={i.quantity} onChange={(e) => setItem(i.key, { quantity: e.target.value.replace(/\D/g, "") })} aria-label="Cantidad" />
                    <Input inputMode="numeric" value={i.unitPrice} onChange={(e) => setItem(i.key, { unitPrice: e.target.value.replace(/\D/g, "") })} placeholder="Precio" aria-label="Precio" />
                    <button type="button" disabled={items.length === 1} onClick={() => setItems((rows) => rows.filter((r) => r.key !== i.key))} className="grid h-11 w-9 place-items-center rounded-full text-slate-400 hover:text-[#b91c1c] disabled:opacity-30" aria-label="Quitar ítem"><Trash2 className="h-4 w-4" /></button>
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" icon={Plus} onClick={() => setItems((rows) => [...rows, { key: seq++, treatmentId: "", description: "", quantity: "1", unitPrice: "" }])}>Agregar ítem</Button>
                  {!discountOn ? <Button size="sm" variant="ghost" onClick={() => setDiscountOn(true)}>Aplicar descuento</Button> : null}
                </div>
              </fieldset>

              {discountOn ? (
                <fieldset className="zs-glass-inner flex flex-col gap-3 rounded-[16px] p-4">
                  <legend className="sr-only">Descuento</legend>
                  <div className="flex items-center justify-between"><b className="text-sm font-semibold text-slate-900">Descuento</b><button type="button" className="text-[13px] font-medium text-slate-500 hover:underline" onClick={() => { setDiscountOn(false); setNeedAuth(false); }}>Quitar</button></div>
                  {catalog.presets.length ? (
                    <Select value={discount.presetId} onChange={(v) => { const p = catalog.presets.find((x) => x.id === v); setDiscount(p ? { kind: p.kind, value: String(p.value), reason: p.reason, presetId: p.id } : { ...discount, presetId: "" }); }} options={[{ value: "", label: "Descuento a mano" }, ...catalog.presets.map((p) => ({ value: p.id, label: p.name, hint: p.kind === "PERCENT" ? `${p.value} %` : formatCLP(p.value) }))]} ariaLabel="Descuento predefinido" />
                  ) : null}
                  <div className="grid grid-cols-[130px_minmax(0,1fr)] gap-2">
                    <Select value={discount.kind} onChange={(v) => setDiscount({ ...discount, kind: v as "PERCENT" | "AMOUNT" })} options={[{ value: "PERCENT", label: "Porcentaje" }, { value: "AMOUNT", label: "Monto fijo" }]} ariaLabel="Tipo de descuento" />
                    <Input inputMode="numeric" value={discount.value} onChange={(e) => setDiscount({ ...discount, value: e.target.value.replace(/\D/g, "") })} placeholder={discount.kind === "PERCENT" ? "% (p. ej. 10)" : "Monto en pesos"} aria-label="Valor del descuento" />
                  </div>
                  <Input value={discount.reason} onChange={(e) => setDiscount({ ...discount, reason: e.target.value })} placeholder="Motivo (convenio, cortesía, paciente frecuente…)" aria-label="Motivo del descuento" />
                </fieldset>
              ) : null}
            </>
          ) : null}

          {/* Resumen */}
          <dl className="flex flex-col gap-1.5 rounded-[16px] bg-[#0d1b2a] px-5 py-4 text-white">
            {!existing && discountAmount > 0 ? (
              <>
                <div className="flex justify-between text-sm text-white/70"><dt>Subtotal</dt><dd className="tabular-nums">{formatCLP(subtotal)}</dd></div>
                <div className="flex justify-between text-sm text-white/70"><dt>Descuento</dt><dd className="tabular-nums">− {formatCLP(discountAmount)}</dd></div>
              </>
            ) : null}
            {coverage ? (
              <>
                {discountAmount <= 0 ? <div className="flex justify-between text-sm text-white/70"><dt>Total de la atención</dt><dd className="tabular-nums">{formatCLP(coverage.total)}</dd></div> : null}
                <div className="flex justify-between text-sm text-white/70"><dt>Cubre {agreement?.name}</dt><dd className="tabular-nums">− {formatCLP(coverage.agreement)}</dd></div>
              </>
            ) : null}
            <div className="flex items-baseline justify-between"><dt className="text-sm text-white/80">{existing ? "Saldo a pagar" : coverage ? "Paga el paciente" : "Total"}</dt><dd className="font-display text-[28px] font-bold tabular-nums tracking-[-1px]">{formatCLP(total)}</dd></div>
          </dl>
          {coverage?.warnings.length ? (
            <ul className="-mt-3 flex flex-col gap-1 text-[13px] text-[var(--warn-text)]">
              {coverage.warnings.map((w) => <li key={w}>{w}</li>)}
            </ul>
          ) : null}

          {/* Pagos */}
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-medium text-slate-900">Cómo paga</legend>
            {pays.map((p) => (
              <div key={p.key} className="zs-glass-inner flex flex-col gap-3 rounded-[16px] p-3">
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Medio de pago">
                  {methodOptions.map(({ id, label, icon: Icon }) => (
                    <button key={id} type="button" role="radio" aria-checked={p.method === id} onClick={() => setPay(p.key, { method: id })}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition ${p.method === id ? "border-[#0d1b2a] bg-[#0d1b2a] text-white" : "border-white/80 bg-white/70 text-slate-600 hover:border-accent"}`}>
                      <Icon className="h-3.5 w-3.5" />{label}
                    </button>
                  ))}
                  {pays.length > 1 ? <button type="button" onClick={() => setPays((rows) => rows.filter((r) => r.key !== p.key))} className="ml-auto grid h-9 w-9 place-items-center rounded-full text-slate-400 hover:text-[#b91c1c]" aria-label="Quitar este pago"><Trash2 className="h-4 w-4" /></button> : null}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Monto"><Input inputMode="numeric" value={p.amount} onChange={(e) => setPay(p.key, { amount: e.target.value.replace(/\D/g, "") })} placeholder="0" /></Field>
                  {p.method === "CASH" ? <Field label="Recibido" optional><Input inputMode="numeric" value={p.received} onChange={(e) => setPay(p.key, { received: e.target.value.replace(/\D/g, "") })} placeholder="Para calcular el vuelto" /></Field> : null}
                  {p.method === "TRANSFER" || p.method === "BONO" ? <Field label={p.method === "BONO" ? "N.º de bono" : "N.º de operación"}><Input value={p.reference} onChange={(e) => setPay(p.key, { reference: e.target.value })} /></Field> : null}
                  {p.method === "POS" ? <Field label="Terminal"><Select value={p.terminalId} onChange={(v) => setPay(p.key, { terminalId: v })} options={catalog.terminals.items.map((t) => ({ value: t.id, label: t.name }))} ariaLabel="Terminal" /></Field> : null}
                  {p.method === "EXTERNAL_CARD" ? (
                    <>
                      <Field label="Máquina"><Select value={p.machine ?? ""} onChange={(v) => setPay(p.key, { machine: v })} options={[{ value: "", label: "Elegir…" }, ...(catalog.externalMachines ?? []).map((m) => ({ value: m.name, label: m.name }))]} ariaLabel="Máquina externa" /></Field>
                      <Field label="Código de autorización" optional><Input value={p.authCode ?? ""} onChange={(e) => setPay(p.key, { authCode: e.target.value.replace(/\s/g, "").slice(0, 20) })} placeholder="Del voucher" /></Field>
                      <Field label="Últimos 4 dígitos" optional><Input inputMode="numeric" value={p.last4 ?? ""} onChange={(e) => setPay(p.key, { last4: e.target.value.replace(/\D/g, "").slice(0, 4) })} placeholder="1234" /></Field>
                    </>
                  ) : null}
                </div>
                {p.method === "CASH" && num(p.received) >= num(p.amount) && num(p.received) > 0 ? <p className="text-sm font-semibold text-[var(--ok-text)]">Vuelto: {formatCLP(num(p.received) - num(p.amount))}</p> : null}
                {p.method === "POS" && catalog.terminals.mode === "simulado" ? <p className="text-[12.5px] text-slate-500">Máquina en modo de prueba (simulada): no se cobra de verdad.</p> : null}
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button size="sm" variant="secondary" icon={Plus} onClick={addPay} disabled={pays.length >= 4}>Agregar otro medio de pago</Button>
              {paying > 0 && remaining > 0 ? <span className="text-sm font-medium text-[var(--warn-text)]">Queda debiendo {formatCLP(remaining)}</span> : null}
            </div>
          </fieldset>

          {needAuth ? (
            <fieldset className="flex flex-col gap-3 rounded-[16px] border border-[#e8a020]/40 bg-[var(--warn-bg)] p-4">
              <legend className="sr-only">Autorización del Administrador</legend>
              <b className="flex items-center gap-2 text-sm font-semibold text-[var(--warn-text)]"><ShieldCheck className="h-4 w-4" />Este descuento supera tu tope: lo autoriza un Administrador</b>
              <Input type="email" autoComplete="off" value={auth.email} onChange={(e) => setAuth({ ...auth, email: e.target.value })} placeholder="Correo del Administrador" aria-label="Correo del Administrador" />
              <Input type="password" autoComplete="new-password" value={auth.password} onChange={(e) => setAuth({ ...auth, password: e.target.value })} placeholder="Contraseña del Administrador" aria-label="Contraseña del Administrador" />
            </fieldset>
          ) : null}

          {error ? <p role="alert" className="rounded-xl border border-[#e5484d]/30 bg-[var(--err-bg)] px-4 py-3 text-sm text-[var(--err-text)]">{error}</p> : null}
        </div>
      )}
    </SidePanel>
  );
}
