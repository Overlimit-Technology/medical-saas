"use client";

import { useState } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { useToast } from "@/presentation/common/dialogs";
import { api } from "../../dashboard/format";
import { Modal, btnGhost, btnPrimary } from "../../dashboard/ui";
import { DialogActions, DialogIntro, ErrorNote, type ClinicRef } from "./DialogParts";

// Restablecer la clave de un usuario del cliente: genera una clave temporal que se muestra una sola vez
// y obliga a cambiarla al entrar. No se envia por correo.
export default function ResetPasswordDialog({
  clinic,
  user,
  onClose,
}: {
  clinic: ClinicRef;
  user: { id: string; name: string; email: string };
  onClose: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ temporaryPassword: string }>(
        `/api/super-admin/clinics/${encodeURIComponent(clinic.id)}/users/${encodeURIComponent(user.id)}/reset-password`,
        { method: "POST", json: {} }
      );
      setPassword(res.temporaryPassword);
      toast({ message: `Clave de ${user.email} restablecida.`, tone: "success" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo restablecer la clave.");
    } finally {
      setBusy(false);
    }
  };

  if (password) {
    return (
      <Modal title="Clave temporal" onClose={onClose}>
        <div className="space-y-3 text-sm text-ink-2">
          <p>
            Nueva clave temporal de <b className="text-ink">{user.name || user.email}</b>.
          </p>
          <div className="rounded-lg border border-warning/30 bg-warning-soft p-3">
            <p className="font-medium text-warning">Se muestra una sola vez</p>
            <div className="mt-2 flex items-center gap-2">
              <code className="flex-1 select-all rounded bg-surface px-3 py-2 font-mono text-base text-ink">{password}</code>
              <button
                type="button"
                className={btnGhost}
                onClick={() => {
                  void navigator.clipboard?.writeText(password).then(() => setCopied(true));
                }}
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? "Copiada" : "Copiar"}
              </button>
            </div>
            <p className="mt-2 text-xs text-warning">
              Entrégala por un canal seguro. El usuario deberá cambiarla al entrar.
            </p>
          </div>
        </div>
        <div className="mt-5 flex justify-end">
          <button type="button" className={btnPrimary} onClick={onClose}>
            Listo
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Restablecer clave" onClose={busy ? () => undefined : onClose}>
      <form onSubmit={submit} className="space-y-4">
        <DialogIntro icon={KeyRound} tone="warning">
          Se generará una clave temporal para <b className="text-ink">{user.name || user.email}</b> ({user.email}). Su clave
          actual deja de funcionar y deberá cambiar la nueva al entrar. Queda registrado en la actividad de {clinic.name}.
        </DialogIntro>
        <ErrorNote error={error} />
        <DialogActions busy={busy} onCancel={onClose} confirmLabel="Restablecer clave" busyLabel="Generando..." />
      </form>
    </Modal>
  );
}
