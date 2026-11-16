"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, Clock3, CreditCard, Lock, Minus, Plus, Receipt, Wallet } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Chip,
  CountUp,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  KpiCard,
  List,
  ListRow,
  SidePanel,
  Skeleton,
  SuccessCheck,
  Table,
  Textarea,
  formatCLP,
  useToast,
} from "@/presentation/ui";
import { refreshShell } from "@/presentation/shell/useShell";
import { chileTime, longToday } from "@/presentation/shell/format";
import { addDaysToDateString, chileDateString } from "@/lib/chileTime";
import ChargePanel from "./ChargePanel";
import { PAYMENT_METHOD_LABEL, PAYMENT_METHODS, type PaymentMethodKey } from "./methods";

type Movement = {
  id: string;
  recordedAt: string;
  status: "PENDING" | "PAID" | "WAIVED";
  amount: number;
  notes: string | null;
  method: PaymentMethodKey | null;
  patientName: string;
  treatmentName: string;
  movementType: "PAYMENT" | "INCOME" | "EXPENSE";
  userName: string | null;
};

type CajaDay = {
  businessDate: string;
  isToday: boolean;
  totals: { income: number; expense: number; net: number; paidCount: number };
  byMethod: Record<string, number>;
  movements: Movement[];
  pending: { id: string; startAt: string; patientName: string; doctorName: string; boxName: string; arrived: boolean; status: string }[];
  closure: {
    closedAt: string;
    closedByName: string;
    totalIncome: number;
    totalExpense: number;
    totalsByMethod: Record<string, number>;
    pendingCount: number;
    notes: string | null;
    changedSinceClosure: boolean;
  } | null;
};

const MOVEMENT_LABEL = { PAYMENT: "Cobro", INCOME: "Ingreso", EXPENSE: "Egreso" } as const;

export default function Caja() {
  const toast = useToast();
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [day, setDay] = useState<CajaDay | null>(null);
  const [charging, setCharging] = useState<string | null>(null);
  const [movement, setMovement] = useState<"INCOME" | "EXPENSE" | null>(null);
  const [closing, setClosing] = useState(false);
  // Día que se mira: null = hoy. Los días pasados son solo para consultar (historial).
  const [fecha, setFecha] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setStatus("loading");
    try {
      const res = await fetch(`/api/caja/dia${fecha ? `?fecha=${fecha}` : ""}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error();
      setDay(json.data);
      setStatus("ready");
    } catch {
      if (!silent) setStatus("error");
    }
  }, [fecha]);

  useEffect(() => {
    void load();
  }, [load]);

  const reload = () => {
    void load(true);
    refreshShell();
  };

  if (status === "error") {
    return (
      <Card>
        <ErrorState title="No pudimos cargar la caja" onRetry={() => void load()} />
      </Card>
    );
  }

  const closure = day?.closure;
  const isToday = !fecha;
  const today = chileDateString(new Date());
  const shownDate = fecha ?? today;
  const goDay = (delta: number) => {
    const next = addDaysToDateString(shownDate, delta);
    setFecha(next >= today ? null : next);
  };
  const pastRaw = fecha ? new Date(`${fecha}T12:00:00Z`).toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }) : "";
  const pastLabel = pastRaw.charAt(0).toUpperCase() + pastRaw.slice(1);
  const methodRows = day ? Object.entries(day.byMethod).sort((a, b) => b[1] - a[1]) : [];

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 animate-rise">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1">
            <IconButton icon={ChevronLeft} label="Día anterior" size="sm" onClick={() => goDay(-1)} />
            <p className="text-sm text-ink-2">{isToday ? longToday() : pastLabel}</p>
            <IconButton icon={ChevronRight} label="Día siguiente" size="sm" onClick={() => goDay(1)} disabled={isToday} />
            {!isToday ? <Button size="sm" variant="ghost" onClick={() => setFecha(null)}>Volver a hoy</Button> : null}
          </div>
          <h1 className="font-display text-[40px] font-bold leading-[1.12] tracking-[-1.5px] text-ink max-sm:text-[30px] max-sm:tracking-[-1px]">Caja</h1>
          <p className="mt-3 max-w-[640px] font-display text-[17px] font-medium leading-relaxed text-slate-600 max-sm:text-[15.5px]">
            {isToday ? "Lo cobrado hoy, lo que falta por cobrar y el cierre del día." : "Historial: lo que se cobró ese día y cómo quedó el cierre. Solo para consultar."}
          </p>
        </div>
        {isToday ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" icon={Plus} onClick={() => setMovement("INCOME")}>Ingreso</Button>
            <Button variant="secondary" icon={Minus} onClick={() => setMovement("EXPENSE")}>Egreso</Button>
            <Button icon={Lock} onClick={() => setClosing(true)} disabled={!day}>
              {closure ? "Volver a cerrar" : "Cerrar caja"}
            </Button>
          </div>
        ) : null}
      </header>

      {closure ? (
        <div
          role="status"
          className={`flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3 text-sm ${closure.changedSinceClosure ? "border-warning/30 bg-warning-soft text-warning" : "border-success/30 bg-success-soft text-success"}`}
        >
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden />
          <span className="flex-1">
            Caja cerrada a las {chileTime(closure.closedAt)} por {closure.closedByName}: {formatCLP(closure.totalIncome - closure.totalExpense)}.
            {closure.changedSinceClosure ? (isToday ? " Hubo movimientos después del cierre: vuelve a cerrar para guardar los totales nuevos." : " Hubo movimientos después del cierre.") : ""}
          </span>
        </div>
      ) : !isToday && status === "ready" ? (
        <div role="status" className="flex items-center gap-3 rounded-2xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
          <CircleAlert className="h-5 w-5 shrink-0" aria-hidden />
          <span>Ese día no se cerró la caja.</span>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {status === "loading" || !day ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[124px] rounded-2xl" />)
        ) : (
          <>
            <KpiCard highlight label="Saldo del día" value={day.totals.net} format={formatCLP} icon={Wallet} />
            <KpiCard label="Cobrado" value={day.totals.income} format={formatCLP} icon={ArrowDownLeft} />
            <KpiCard label="Egresos" value={day.totals.expense} format={formatCLP} icon={ArrowUpRight} />
            {isToday ? (
              <KpiCard label="Por cobrar ahora" value={day.pending.length} icon={Clock3} onClick={() => document.getElementById("por-cobrar")?.scrollIntoView({ behavior: "smooth" })} />
            ) : (
              <KpiCard label="Cobros" value={day.totals.paidCount} icon={Receipt} />
            )}
          </>
        )}
      </div>

      <div className={isToday ? "grid gap-6 lg:grid-cols-[1fr_320px]" : "grid gap-6"}>
        {isToday ? (
        <Card padded={false} id="por-cobrar" className="overflow-hidden">
          <div className="px-5 pt-5">
            {/* QA sesión 10: aclara la diferencia con "Cobros" de Tareas (que incluye días anteriores). */}
            <CardHeader
              title="Por cobrar hoy"
              description="Citas de hoy que ya empezaron o ya llegaron y siguen sin cobrar."
              action={<a href="/tareas" className="whitespace-nowrap text-sm font-medium text-accent-strong hover:underline">Cobros de otros días</a>}
            />
          </div>
          {status === "loading" || !day ? (
            <div className="space-y-2 px-5 pb-5">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
          ) : day.pending.length === 0 ? (
            <EmptyState compact icon={CheckCircle2} title="Nada pendiente por cobrar" description="Cuando un paciente llegue o empiece su hora, aparece aquí para cobrarle." />
          ) : (
            <List className="rounded-none border-x-0 border-b-0 shadow-none">
              {day.pending.map((p, i) => (
                <ListRow
                  key={p.id}
                  index={i}
                  leading={<span className="w-12 shrink-0 font-display text-sm font-bold tabular-nums text-ink">{chileTime(p.startAt)}</span>}
                  title={p.patientName}
                  meta={`${p.doctorName} · ${p.boxName}`}
                  trailing={
                    <span className="flex items-center gap-2">
                      {p.arrived ? <Badge tone="accent" dot className="hidden sm:inline-flex">Llegó</Badge> : null}
                      <Button size="sm" variant="soft" icon={CreditCard} onClick={() => setCharging(p.id)}>Cobrar</Button>
                    </span>
                  }
                />
              ))}
            </List>
          )}
        </Card>
        ) : null}

        <Card>
          <CardHeader title="Por medio de pago" description={isToday ? "Lo cobrado hoy." : "Lo cobrado ese día."} />
          {status === "loading" || !day ? (
            <Skeleton className="h-24" />
          ) : methodRows.length === 0 ? (
            <p className="text-sm text-ink-3">{isToday ? "Todavía no hay cobros hoy." : "Ese día no hubo cobros."}</p>
          ) : (
            <dl className="space-y-2">
              {methodRows.map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-3 text-sm">
                  <dt className="text-ink-2">{PAYMENT_METHOD_LABEL[k as PaymentMethodKey] ?? PAYMENT_METHOD_LABEL.UNKNOWN}</dt>
                  <dd className="font-semibold tabular-nums text-ink">{formatCLP(v)}</dd>
                </div>
              ))}
            </dl>
          )}
        </Card>
      </div>

      <section aria-labelledby="movimientos">
        <h2 id="movimientos" className="mb-3 font-display text-lg font-bold text-ink">{isToday ? "Movimientos de hoy" : "Movimientos del día"}</h2>
        <Table<Movement>
          caption={isToday ? "Movimientos de caja de hoy" : "Movimientos de caja del día"}
          status={status === "loading" ? "loading" : "ready"}
          rows={day?.movements ?? []}
          rowKey={(r) => `${r.movementType}-${r.id}`}
          empty={<EmptyState compact icon={Receipt} title={isToday ? "Todavía no hay movimientos hoy" : "Ese día no hubo movimientos"} description="Los cobros, ingresos y egresos del día aparecen aquí." />}
          columns={[
            { key: "hora", header: "Hora", render: (r) => <span className="tabular-nums">{chileTime(r.recordedAt)}</span> },
            { key: "tipo", header: "Tipo", render: (r) => <Badge tone={r.movementType === "EXPENSE" ? "danger" : r.status === "PAID" ? "success" : "warning"}>{r.status === "PENDING" ? "Pendiente" : r.status === "WAIVED" ? "Exento" : MOVEMENT_LABEL[r.movementType]}</Badge> },
            { key: "detalle", header: "Detalle", render: (r) => (r.movementType === "PAYMENT" ? <span><span className="font-medium">{r.patientName}</span><span className="text-ink-3"> · {r.treatmentName}</span></span> : r.notes) },
            { key: "medio", header: "Medio", hideOnMobile: true, render: (r) => (r.method ? PAYMENT_METHOD_LABEL[r.method] : <span className="text-ink-3">—</span>) },
            { key: "quien", header: "Registró", hideOnMobile: true, render: (r) => r.userName ?? <span className="text-ink-3">—</span> },
            { key: "monto", header: "Monto", align: "right", render: (r) => <span className={r.amount < 0 ? "text-danger" : "text-ink"}>{formatCLP(r.amount)}</span> },
          ]}
        />
      </section>

      <ChargePanel appointmentId={charging} onClose={() => setCharging(null)} onCharged={reload} />
      <MovementPanel
        type={movement}
        onClose={() => setMovement(null)}
        onSaved={(msg) => {
          toast({ tone: "success", message: msg });
          reload();
        }}
      />
      <ClosePanel open={closing} day={day} onClose={() => setClosing(false)} onClosed={(d) => { setDay(d); refreshShell(); }} />
    </div>
  );
}

function MovementPanel({ type, onClose, onSaved }: { type: "INCOME" | "EXPENSE" | null; onClose: () => void; onSaved: (msg: string) => void }) {
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethodKey>("CASH");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (type) {
      setDescription("");
      setAmount("");
      setMethod("CASH");
      setError(null);
    }
  }, [type]);

  const income = type === "INCOME";
  const save = async () => {
    const value = Number(amount);
    if (!description.trim()) return setError(income ? "Escribe de qué es el ingreso." : "Escribe en qué se gastó.");
    if (!value || value <= 0) return setError("Escribe un monto mayor a $0.");
    setSaving(true);
    try {
      const res = await fetch("/api/caja/movimientos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, description: description.trim(), amount: value, method }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo guardar.");
      onSaved(`${income ? "Ingreso" : "Egreso"} de ${formatCLP(value)} registrado.`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SidePanel
      open={Boolean(type)}
      onClose={onClose}
      title={income ? "Registrar un ingreso" : "Registrar un egreso"}
      description={income ? "Dinero que entra a la caja y no es el cobro de una cita." : "Dinero que sale de la caja: compras, vueltos, retiros."}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button variant={income ? "primary" : "danger"} loading={saving} onClick={save}>Guardar {income ? "ingreso" : "egreso"}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <Field label={income ? "De qué es" : "En qué se gastó"}>
          <Textarea rows={2} maxLength={250} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={income ? "Ej: venta de crema" : "Ej: compra de guantes"} />
        </Field>
        <Field label="Monto" hint="En pesos, sin puntos.">
          <Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ""))} />
        </Field>
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-ink">Medio de pago</legend>
          <div className="flex flex-wrap gap-2">
            {PAYMENT_METHODS.map((m) => <Chip key={m} label={PAYMENT_METHOD_LABEL[m]} selected={method === m} onClick={() => setMethod(m)} />)}
          </div>
        </fieldset>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      </div>
    </SidePanel>
  );
}

function ClosePanel({ open, day, onClose, onClosed }: { open: boolean; day: CajaDay | null; onClose: () => void; onClosed: (d: CajaDay) => void }) {
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<CajaDay | null>(null);

  useEffect(() => {
    if (open) {
      setNotes("");
      setError(null);
      setDone(null);
    }
  }, [open]);

  const close = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/caja/cierre", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notes: notes.trim() || null }) });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo cerrar la caja.");
      setDone(json.data);
      onClosed(json.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cerrar la caja.");
    } finally {
      setSaving(false);
    }
  };

  const methods = day ? Object.entries(day.byMethod) : [];
  return (
    <SidePanel
      open={open}
      onClose={onClose}
      title={done ? "Caja cerrada" : "Cerrar la caja de hoy"}
      description={done ? undefined : "Se guardan los totales de este momento. Si después entra otro cobro, puedes volver a cerrar."}
      footer={
        done ? (
          <Button onClick={onClose}>Listo</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button icon={Lock} loading={saving} onClick={close}>Cerrar caja</Button>
          </>
        )
      }
    >
      {done ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <SuccessCheck play size={64} />
          <p className="font-display text-3xl font-bold"><CountUp value={done.totals.net} format={formatCLP} /></p>
          <p className="text-sm text-ink-2">Quedó guardado con la hora y tu nombre.</p>
        </div>
      ) : day ? (
        <div className="flex flex-col gap-5">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl bg-surface-2 p-3"><dt className="text-ink-3">Cobrado</dt><dd className="font-semibold tabular-nums">{formatCLP(day.totals.income)}</dd></div>
            <div className="rounded-xl bg-surface-2 p-3"><dt className="text-ink-3">Egresos</dt><dd className="font-semibold tabular-nums">{formatCLP(day.totals.expense)}</dd></div>
            <div className="col-span-2 rounded-xl bg-accent-soft p-3"><dt className="text-accent-strong">Saldo</dt><dd className="font-display text-2xl font-bold tabular-nums text-ink">{formatCLP(day.totals.net)}</dd></div>
          </dl>
          {methods.length ? (
            <div>
              <p className="mb-2 text-sm font-medium text-ink">Cuenta el efectivo y compara</p>
              <dl className="space-y-1.5 text-sm">
                {methods.map(([k, v]) => (
                  <div key={k} className="flex justify-between"><dt className="text-ink-2">{PAYMENT_METHOD_LABEL[k as PaymentMethodKey] ?? PAYMENT_METHOD_LABEL.UNKNOWN}</dt><dd className="tabular-nums">{formatCLP(v)}</dd></div>
                ))}
              </dl>
            </div>
          ) : null}
          {day.pending.length ? (
            <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning">Quedan {day.pending.length} citas sin cobrar. Puedes cerrar igual; quedarán anotadas.</p>
          ) : null}
          <Field label="Nota del cierre" optional hint="Ej: faltan $2.000 en efectivo, se informó a administración.">
            <Textarea rows={2} maxLength={250} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        </div>
      ) : null}
    </SidePanel>
  );
}
