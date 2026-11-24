"use client";

import { useMemo, useState } from "react";
import { CalendarPlus } from "lucide-react";
import { useToast } from "@/presentation/common/dialogs";
import { api } from "../../dashboard/format";
import { Field, Modal, inputClass } from "../../dashboard/ui";
import { chileDate } from "../labels";
import { DialogActions, DialogIntro, ErrorNote, type ClinicRef } from "./DialogParts";

const DAY_MS = 86_400_000;
const QUICK = [7, 14, 30];

// Extender la prueba gratuita. Los dias se suman al fin vigente (o desde hoy si ya vencio), como hace el servidor.
export default function ExtendTrialDialog({
  clinic,
  onClose,
  onDone,
}: {
  clinic: ClinicRef & { trialEndsAt: string | null };
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [days, setDays] = useState("7");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const n = Number(days);
  const valid = Number.isInteger(n) && n >= 1 && n <= 90;
  const newEnd = useMemo(() => {
    if (!valid) return null;
    const base = clinic.trialEndsAt ? Math.max(new Date(clinic.trialEndsAt).getTime(), Date.now()) : Date.now();
    return new Date(base + n * DAY_MS).toISOString();
  }, [clinic.trialEndsAt, n, valid]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return setError("Indica entre 1 y 90 días.");
    setBusy(true);
    setError(null);
    try {
      await api(`/api/super-admin/clinics/${encodeURIComponent(clinic.id)}/action`, {
        method: "POST",
        json: { action: "extend_trial", days: n, ...(note.trim() ? { note: note.trim() } : {}) },
      });
      toast({ message: `Prueba de ${clinic.name} extendida ${n} días.`, tone: "success" });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo extender la prueba.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Extender prueba de ${clinic.name}`} onClose={busy ? () => undefined : onClose}>
      <form onSubmit={submit} className="space-y-4">
        <DialogIntro icon={CalendarPlus}>
          {clinic.trialEndsAt ? (
            <>
              La prueba termina el <b className="text-ink">{chileDate(clinic.trialEndsAt)}</b>. Los días se suman a esa fecha
              (o desde hoy si ya venció).
            </>
          ) : (
            "Los días se suman desde hoy."
          )}
        </DialogIntro>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Días rápidos">
          {QUICK.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => setDays(String(q))}
              aria-pressed={days === String(q)}
              className={`rounded-full border px-3 py-1.5 text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                days === String(q) ? "border-accent-strong bg-accent-soft text-accent-strong" : "border-line bg-white/70 text-ink hover:bg-white"
              }`}
            >
              {q} días
            </button>
          ))}
        </div>
        <Field label="Días a agregar" hint={newEnd ? `Nueva fecha de término: ${chileDate(newEnd)}` : "Entre 1 y 90."}>
          <input
            className={inputClass}
            type="number"
            min={1}
            max={90}
            value={days}
            onChange={(e) => setDays(e.target.value)}
            required
          />
        </Field>
        <Field label="Nota interna (opcional)">
          <input className={inputClass} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <ErrorNote error={error} />
        <DialogActions busy={busy} onCancel={onClose} confirmLabel="Extender prueba" busyLabel="Extendiendo..." disabled={!valid} />
      </form>
    </Modal>
  );
}
