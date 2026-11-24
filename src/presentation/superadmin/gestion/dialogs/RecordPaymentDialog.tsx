"use client";

import { useEffect, useMemo, useState } from "react";
import { Banknote } from "lucide-react";
import type { ChargeRowDto, ClientListDto, PaymentMethod, PaymentRowDto } from "@/server/super-admin/gestion/dto";
import { useToast } from "@/presentation/common/dialogs";
import Select from "@/presentation/common/Select";
import { api } from "../../dashboard/format";
import { Field, Modal, inputClass } from "../../dashboard/ui";
import { EMAIL_STATUS_TEXT, PAYMENT_METHOD_OPTIONS, chileToday, periodLabel, shiftPeriod } from "../labels";
import { CheckRow, DialogActions, DialogIntro, ErrorNote, type ClinicRef } from "./DialogParts";

type PaymentResult = {
  payment: PaymentRowDto;
  charge: ChargeRowDto;
  clinic: { status: string; isActive: boolean };
  receiptEmail: string | null;
};

const MAX_AMOUNT = 100_000_000;

// Registrar un pago manual (artboard Acciones C): pagos hechos fuera del sistema (transferencia, efectivo...).
// Sin `clinic` muestra un selector de clientes.
export default function RecordPaymentDialog({
  clinic,
  defaultPeriod,
  defaultAmount,
  suspended,
  onClose,
  onDone,
}: {
  clinic?: ClinicRef;
  defaultPeriod?: string;
  defaultAmount?: number;
  suspended?: boolean;
  onClose: () => void;
  onDone: (r: PaymentResult) => void;
}) {
  const toast = useToast();
  const today = useMemo(() => chileToday(), []);
  const [clinicId, setClinicId] = useState(clinic?.id ?? "");
  const [clients, setClients] = useState<{ value: string; label: string; hint?: string }[] | null>(null);
  const [clientsError, setClientsError] = useState<string | null>(null);
  const [amount, setAmount] = useState(defaultAmount ? String(defaultAmount) : "");
  const [paidAt, setPaidAt] = useState(today.date);
  const [method, setMethod] = useState<PaymentMethod>("TRANSFER");
  const [period, setPeriod] = useState(defaultPeriod ?? today.period);
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [reactivate, setReactivate] = useState(suspended ?? true);
  const [sendReceipt, setSendReceipt] = useState(true);
  const [overpayAllowed, setOverpayAllowed] = useState(false);
  const [allowOverpayment, setAllowOverpayment] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (clinic) return;
    let alive = true;
    api<ClientListDto>("/api/super-admin/clinics/search?pageSize=100")
      .then((res) => {
        if (!alive) return;
        setClients(res.items.map((c) => ({ value: c.id, label: c.name, hint: c.statusLabel })));
      })
      .catch((err) => alive && setClientsError(err instanceof Error ? err.message : "No se pudieron cargar los clientes."));
    return () => {
      alive = false;
    };
  }, [clinic]);

  // Periodos: tres meses atras, el actual y dos adelante (el servidor valida el rango real del cliente).
  const periodOptions = useMemo(() => {
    const set = new Set<string>();
    for (let d = -3; d <= 2; d += 1) set.add(shiftPeriod(today.period, d));
    if (defaultPeriod) set.add(defaultPeriod);
    return Array.from(set).sort().reverse().map((p) => ({ value: p, label: periodLabel(p) }));
  }, [today.period, defaultPeriod]);

  const clinicName = clinic?.name ?? clients?.find((c) => c.value === clinicId)?.label ?? "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const value = Number(amount.replace(/[.\s$]/g, ""));
    if (!clinicId) return setError("Elige un cliente.");
    if (!Number.isInteger(value) || value <= 0) return setError("El monto debe ser un número entero mayor a 0 (CLP).");
    if (value > MAX_AMOUNT) return setError("El monto supera el máximo permitido.");
    if (!paidAt || paidAt > today.date) return setError("La fecha del pago no puede ser futura.");
    if (allowOverpayment && note.trim().length < 5) return setError("Para registrar un sobrepago escribe el motivo en la nota.");
    setBusy(true);
    try {
      const res = await api<PaymentResult>("/api/super-admin/billing/payments", {
        method: "POST",
        json: {
          clinicId,
          period,
          amount: value,
          paidAt,
          method,
          reference: reference.trim() || null,
          note: note.trim() || null,
          reactivate,
          sendReceipt,
          ...(allowOverpayment ? { allowOverpayment: true } : {}),
        },
      });
      const partial = res.charge.status !== "PAID";
      const mail = res.receiptEmail ? ` ${EMAIL_STATUS_TEXT[res.receiptEmail] ?? ""}` : "";
      toast({
        message: `Pago registrado${clinicName ? ` para ${clinicName}` : ""}${partial ? " (pago parcial)" : ""}.${mail}`,
        tone: "success",
      });
      onDone(res);
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo registrar el pago.";
      if (/sobrepago/i.test(message)) setOverpayAllowed(true);
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={clinic ? `Registrar pago de ${clinic.name}` : "Registrar pago manual"} onClose={busy ? () => undefined : onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        <DialogIntro icon={Banknote}>Para pagos hechos fuera del sistema, como transferencia o efectivo.</DialogIntro>

        {!clinic && (
          <div className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">Cliente</span>
            {clientsError ? (
              <ErrorNote error={clientsError} />
            ) : (
              <Select
                ariaLabel="Cliente"
                value={clinicId}
                onChange={setClinicId}
                options={clients ?? []}
                placeholder={clients ? "Elige un cliente" : "Cargando clientes..."}
                disabled={!clients}
                searchable
                searchPlaceholder="Buscar cliente..."
              />
            )}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Monto (CLP)">
            <input
              className={inputClass}
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Ej.: 59990"
              required
              autoFocus
            />
          </Field>
          <Field label="Fecha del pago">
            <input className={inputClass} type="date" max={today.date} value={paidAt} onChange={(e) => setPaidAt(e.target.value)} required />
          </Field>
          <div className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">Método</span>
            <Select ariaLabel="Método de pago" value={method} onChange={(v) => setMethod(v as PaymentMethod)} options={PAYMENT_METHOD_OPTIONS} />
          </div>
          <div className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">Período que cubre</span>
            <Select ariaLabel="Período que cubre" value={period} onChange={setPeriod} options={periodOptions} />
          </div>
          <Field label="Referencia (opcional)" hint="N° de transferencia u otro dato para ubicar el pago.">
            <input className={inputClass} maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
          <Field label={allowOverpayment ? "Nota (motivo del sobrepago)" : "Nota (opcional)"}>
            <input className={inputClass} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>

        <div className="space-y-2">
          <CheckRow checked={reactivate} onChange={setReactivate}>
            Reactivar el cliente si estaba suspendido
          </CheckRow>
          <CheckRow checked={sendReceipt} onChange={setSendReceipt}>
            Enviar comprobante por correo
          </CheckRow>
          {overpayAllowed && (
            <CheckRow checked={allowOverpayment} onChange={setAllowOverpayment}>
              Registrar igual como sobrepago (explica el motivo en la nota)
            </CheckRow>
          )}
        </div>

        <ErrorNote error={error} />
        <DialogActions busy={busy} onCancel={onClose} confirmLabel="Registrar pago" busyLabel="Registrando..." />
      </form>
    </Modal>
  );
}
