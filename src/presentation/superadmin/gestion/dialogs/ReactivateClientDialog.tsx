"use client";

import { useState } from "react";
import { PlayCircle } from "lucide-react";
import type { ClientStatus } from "@/server/super-admin/gestion/dto";
import { useToast } from "@/presentation/common/dialogs";
import Select from "@/presentation/common/Select";
import { api } from "../../dashboard/format";
import { Field, Modal, inputClass } from "../../dashboard/ui";
import { chileDate } from "../labels";
import { DialogActions, DialogIntro, ErrorNote, type ClinicRef } from "./DialogParts";

type Until = "NEXT_CHARGE" | "GRACE_7" | "NONE";

// Activar o reactivar a mano (artboard Acciones B): vuelve a Activo sin esperar un pago; queda anotado quien y por que.
export default function ReactivateClientDialog({
  clinic,
  onClose,
  onDone,
}: {
  clinic: ClinicRef & { nextChargeDueDate: string | null };
  onClose: () => void;
  onDone: (r: { status: ClientStatus }) => void;
}) {
  const toast = useToast();
  const [until, setUntil] = useState<Until>("NEXT_CHARGE");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const options = [
    {
      value: "NEXT_CHARGE",
      label: clinic.nextChargeDueDate ? `Próximo cobro (${chileDate(clinic.nextChargeDueDate)})` : "Próximo cobro",
    },
    { value: "GRACE_7", label: "7 días de gracia" },
    { value: "NONE", label: "Sin fecha (hasta nuevo aviso)" },
  ];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/api/super-admin/clinics/${encodeURIComponent(clinic.id)}/action`, {
        method: "POST",
        json: { action: "reactivate", until, ...(note.trim() ? { note: note.trim() } : {}) },
      });
      toast({ message: `${clinic.name} fue reactivado.`, tone: "success" });
      onDone({ status: "ACTIVO" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo reactivar el cliente.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Reactivar a ${clinic.name}`} onClose={busy ? () => undefined : onClose}>
      <form onSubmit={submit} className="space-y-4">
        <DialogIntro icon={PlayCircle}>
          Vuelve a estado Activo ahora mismo, sin esperar un pago. Queda anotado quién lo hizo y por qué.
        </DialogIntro>
        <div className="block text-sm">
          <span id="reactivate-until-label" className="mb-1 block font-medium text-slate-700">
            Activo hasta
          </span>
          <Select ariaLabel="Activo hasta" value={until} onChange={(v) => setUntil(v as Until)} options={options} />
          <span className="mt-1 block text-xs text-slate-500">
            Es una fecha de referencia: el cliente no se suspende solo al llegar a ella.
          </span>
        </div>
        <Field label="Nota interna" hint="Queda en la actividad del cliente. Hasta 500 caracteres.">
          <textarea
            className={inputClass}
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ej.: acordado por WhatsApp, pagará el viernes."
          />
        </Field>
        <ErrorNote error={error} />
        <DialogActions busy={busy} onCancel={onClose} confirmLabel="Reactivar cliente" busyLabel="Reactivando..." />
      </form>
    </Modal>
  );
}
