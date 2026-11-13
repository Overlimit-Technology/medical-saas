"use client";

import { useEffect, useState } from "react";
import { Banknote, CreditCard, Landmark, MoreHorizontal, WalletCards } from "lucide-react";
import { Button, Chip, ErrorState, Field, Input, Select, SidePanel, Skeleton, SuccessCheck, Textarea, formatCLP, useToast } from "@/presentation/ui";
import { refreshShell } from "@/presentation/shell/useShell";
import { chileShortDate, chileTime } from "@/presentation/shell/format";
import { PAYMENT_METHOD_LABEL, PAYMENT_METHODS, type PaymentMethodKey } from "./methods";

type Treatment = { id: string; name: string; price: number };
type Appointment = {
  id: string;
  startAt: string;
  patient: { firstName: string; lastName: string };
  doctor: { email: string; profile: { firstName: string; lastName: string } | null };
  box: { name: string };
  paymentStatus: string;
  paymentEntry: { status: string; amount: number; treatment: { id: string; name: string; price: number } } | null;
  treatmentPlan: { treatments: Treatment[] } | null;
};

const METHOD_ICON = { CASH: Banknote, DEBIT: WalletCards, CREDIT: CreditCard, TRANSFER: Landmark, OTHER: MoreHorizontal };

/**
 * Cobrar una cita sin salir de la pantalla (Inicio, Caja; la Agenda y la ficha lo usarán en la sesión 5).
 * Usa /api/caja/citas/[id] (permiso Caja, sin Agenda: QA sesión 10) y agrega el medio de pago.
 */
export default function ChargePanel({ appointmentId, onClose, onCharged }: { appointmentId: string | null; onClose: () => void; onCharged?: () => void }) {
  const toast = useToast();
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [appt, setAppt] = useState<Appointment | null>(null);
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [treatmentId, setTreatmentId] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethodKey>("CASH");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  const load = async (id: string) => {
    setStatus("loading");
    setDone(false);
    setError(null);
    try {
      const [a, t] = await Promise.all([fetch(`/api/caja/citas/${id}`, { cache: "no-store" }), fetch("/api/caja/tratamientos", { cache: "no-store" })]);
      const aj = await a.json();
      const tj = await t.json();
      if (!a.ok || !aj.ok || !t.ok || !tj.ok) throw new Error();
      const item: Appointment = aj.item;
      const list: Treatment[] = tj.items ?? [];
      setAppt(item);
      setTreatments(list);
      const preset = item.paymentEntry?.treatment ?? item.treatmentPlan?.treatments[0] ?? null;
      setTreatmentId(preset?.id ?? "");
      setAmount(String(item.paymentEntry?.amount ?? preset?.price ?? ""));
      setNotes("");
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  };

  useEffect(() => {
    if (appointmentId) void load(appointmentId);
  }, [appointmentId]);

  const patch = (body: Record<string, unknown>) =>
    fetch(`/api/caja/citas/${appointmentId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  const submit = async () => {
    const value = Number(amount.replace(/\./g, "").replace(",", "."));
    if (!treatmentId) return setError("Elige qué se está cobrando.");
    if (!Number.isFinite(value) || value <= 0) return setError("Escribe un monto mayor a $0, sin puntos ni signo $.");
    setSaving(true);
    setError(null);
    try {
      const res = await patch({ paymentStatus: "PAID", paymentTreatmentId: treatmentId, paymentAmount: value, paymentMethod: method, paymentNotes: notes.trim() || null });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo registrar el cobro.");
      setDone(true);
      refreshShell();
      onCharged?.();
      const name = appt ? `${appt.patient.firstName} ${appt.patient.lastName}` : "el paciente";
      toast({
        tone: "success",
        message: `Cobrado ${formatCLP(value)} a ${name} (${PAYMENT_METHOD_LABEL[method].toLowerCase()}).`,
        action: {
          label: "Deshacer",
          onClick: async () => {
            await patch({ paymentStatus: "PENDING", paymentTreatmentId: treatmentId, paymentAmount: value });
            refreshShell();
            onCharged?.();
          },
        },
      });
      window.setTimeout(onClose, 900);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo registrar el cobro.");
    } finally {
      setSaving(false);
    }
  };

  const patientName = appt ? `${appt.patient.firstName} ${appt.patient.lastName}` : "";
  const doctorName = appt?.doctor.profile ? `${appt.doctor.profile.firstName} ${appt.doctor.profile.lastName}` : appt?.doctor.email ?? "";

  return (
    <SidePanel
      open={Boolean(appointmentId)}
      onClose={onClose}
      title={patientName ? `Cobrar a ${patientName}` : "Cobrar"}
      description={appt ? `${chileShortDate(appt.startAt)} · ${chileTime(appt.startAt)} · ${doctorName} · ${appt.box.name}` : undefined}
      footer={
        status === "ready" && !done ? (
          <>
            <Button variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button onClick={submit} loading={saving}>
              Cobrar {amount ? formatCLP(Number(amount.replace(/\./g, "")) || 0) : ""}
            </Button>
          </>
        ) : undefined
      }
    >
      {status === "loading" ? (
        <div className="space-y-4" role="status" aria-label="Cargando la cita">
          <Skeleton className="h-11" />
          <Skeleton className="h-11" />
          <Skeleton className="h-24" />
        </div>
      ) : status === "error" ? (
        <ErrorState compact title="No pudimos abrir esta cita" onRetry={() => appointmentId && void load(appointmentId)} />
      ) : done ? (
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <SuccessCheck play />
          <p className="font-display text-xl font-bold">Cobro registrado</p>
          <p className="text-sm text-ink-2">Ya suma a la caja del día.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {appt?.paymentEntry?.status === "PAID" ? (
            <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning">
              Esta cita ya está cobrada ({formatCLP(appt.paymentEntry.amount)}). Si guardas, se corrige ese cobro; no se cobra dos veces.
            </p>
          ) : null}
          <Field label="Qué se cobra" hint="El precio se completa solo; puedes cambiarlo si hay descuento.">
            <Select
              value={treatmentId}
              onChange={(v) => {
                setTreatmentId(v);
                const t = treatments.find((x) => x.id === v);
                if (t) setAmount(String(t.price));
              }}
              placeholder="Elige un tratamiento"
              options={treatments.map((t) => ({ value: t.id, label: t.name, hint: formatCLP(t.price) }))}
            />
          </Field>
          <Field label="Monto" hint="En pesos, sin puntos.">
            <Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ""))} trailing={<span className="pr-2 text-sm text-ink-3">CLP</span>} />
          </Field>
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ink">Medio de pago</legend>
            <div className="flex flex-wrap gap-2">
              {PAYMENT_METHODS.map((m) => (
                <Chip key={m} label={PAYMENT_METHOD_LABEL[m]} icon={METHOD_ICON[m]} selected={method === m} onClick={() => setMethod(m)} />
              ))}
            </div>
          </fieldset>
          <Field label="Nota" optional>
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ej: pagó con descuento de convenio" maxLength={250} />
          </Field>
          {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        </div>
      )}
    </SidePanel>
  );
}
