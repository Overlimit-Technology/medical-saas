"use client";

import { useState } from "react";
import { PauseCircle } from "lucide-react";
import type { ClientStatus, SuspensionReason } from "@/server/super-admin/gestion/dto";
import { useToast } from "@/presentation/common/dialogs";
import { api } from "../../dashboard/format";
import { Field, Modal, inputClass } from "../../dashboard/ui";
import { EMAIL_STATUS_TEXT, SUSPENSION_REASON_LABEL } from "../labels";
import { CheckRow, DialogActions, DialogIntro, ErrorNote, RadioCard, type ClinicRef } from "./DialogParts";

const REASONS: SuspensionReason[] = ["FALTA_PAGO", "SOLICITUD_CLIENTE", "USO_INDEBIDO", "OTRO"];

// Suspender un cliente (artboard Acciones A): motivo obligatorio, nota interna y aviso opcional al administrador.
export default function SuspendClientDialog({
  clinic,
  defaultReason = "FALTA_PAGO",
  onClose,
  onDone,
}: {
  clinic: ClinicRef;
  defaultReason?: SuspensionReason;
  onClose: () => void;
  onDone: (r: { status: ClientStatus }) => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState<SuspensionReason>(defaultReason);
  const [note, setNote] = useState("");
  const [notifyAdmin, setNotifyAdmin] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ notice?: string }>(`/api/super-admin/clinics/${encodeURIComponent(clinic.id)}/action`, {
        method: "POST",
        json: { action: "suspend", reason, notifyAdmin, ...(note.trim() ? { note: note.trim() } : {}) },
      });
      const mail = res.notice ? ` ${EMAIL_STATUS_TEXT[res.notice] ?? ""}` : "";
      toast({ message: `${clinic.name} quedó suspendido.${mail}`, tone: res.notice === "FALLIDO" ? "info" : "success" });
      onDone({ status: "SUSPENDIDO" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo suspender el cliente.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`¿Suspender a ${clinic.name}?`} onClose={busy ? () => undefined : onClose}>
      <form onSubmit={submit} className="space-y-4">
        <DialogIntro icon={PauseCircle} tone="danger">
          Sus usuarios no podrán entrar. Los datos de pacientes se conservan intactos y puedes reactivarlo cuando quieras.
        </DialogIntro>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-slate-700">Motivo</legend>
          {REASONS.map((r) => (
            <RadioCard
              key={r}
              name="suspension-reason"
              value={r}
              checked={reason === r}
              onChange={(v) => setReason(v as SuspensionReason)}
              label={SUSPENSION_REASON_LABEL[r]}
            />
          ))}
        </fieldset>
        <Field label="Nota interna (opcional)" hint="Queda en la actividad del cliente. Hasta 500 caracteres.">
          <textarea
            className={inputClass}
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ej.: dos meses sin pago, se le avisó por WhatsApp."
          />
        </Field>
        <CheckRow checked={notifyAdmin} onChange={setNotifyAdmin}>
          Avisar por correo al administrador del cliente
        </CheckRow>
        <ErrorNote error={error} />
        <DialogActions busy={busy} onCancel={onClose} confirmLabel="Suspender cliente" busyLabel="Suspendiendo..." danger />
      </form>
    </Modal>
  );
}
