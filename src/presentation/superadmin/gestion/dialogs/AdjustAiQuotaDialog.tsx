"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import type { AiQuotaDto, AiQuotaRule } from "@/server/super-admin/gestion/dto";
import { useToast } from "@/presentation/common/dialogs";
import { api } from "../../dashboard/format";
import { Field, Modal, inputClass } from "../../dashboard/ui";
import { AI_RULE_HELP, AI_RULE_LABEL, formatTokens } from "../labels";
import { CheckRow, DialogActions, DialogIntro, ErrorNote, RadioCard, type ClinicRef } from "./DialogParts";

const RULES: AiQuotaRule[] = ["AVISAR", "PAUSAR", "COBRAR_EXCESO"];

// Ajustar / ampliar la cuota mensual de IA de un cliente, su regla al llegar a la cuota y la pausa manual.
// Por defecto nada bloquea: solo PAUSAR (con cuota agotada) o la pausa manual detienen la IA del cliente.
export default function AdjustAiQuotaDialog({
  clinic,
  ai,
  onClose,
  onDone,
}: {
  clinic: ClinicRef;
  ai: AiQuotaDto;
  onClose: () => void;
  onDone: (ai: AiQuotaDto) => void;
}) {
  const toast = useToast();
  const [quota, setQuota] = useState(ai.overrideQuota === null ? "" : String(ai.overrideQuota));
  const [rule, setRule] = useState<AiQuotaRule | "GLOBAL">(ai.ruleIsDefault ? "GLOBAL" : ai.rule);
  const [paused, setPaused] = useState(ai.paused);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const raw = quota.replace(/[.\s]/g, "");
    const value = raw === "" ? null : Number(raw);
    if (value !== null && (!Number.isInteger(value) || value < 0)) {
      setError("La cuota debe ser un número entero de tokens (0 o más), o quedar vacía para usar la del plan.");
      return;
    }
    setBusy(true);
    try {
      const res = await api<{ ai: AiQuotaDto; notice?: string }>(`/api/super-admin/clinics/${encodeURIComponent(clinic.id)}/ai`, {
        method: "PATCH",
        json: {
          quotaOverride: value,
          rule: rule === "GLOBAL" ? null : rule,
          paused,
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      });
      toast({ message: `IA de ${clinic.name} actualizada.${res.notice ? ` ${res.notice}` : ""}`, tone: "success" });
      onDone(res.ai);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo actualizar la IA del cliente.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Cuota de IA de ${clinic.name}`} onClose={busy ? () => undefined : onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        <DialogIntro icon={Sparkles}>
          Este mes lleva <b className="text-ink">{formatTokens(ai.usedTokens)}</b> tokens
          {ai.quota !== null ? (
            <>
              {" "}de <b className="text-ink">{formatTokens(ai.quota)}</b>
            </>
          ) : (
            " y no tiene cuota"
          )}
          . La cuota se reinicia el día 1 de cada mes.
        </DialogIntro>
        <Field label="Cuota mensual de IA (tokens)" hint="Déjala vacía para usar la cuota del plan. 0 = sin tokens.">
          <input
            className={inputClass}
            inputMode="numeric"
            value={quota}
            onChange={(e) => setQuota(e.target.value)}
            placeholder="Cuota del plan"
          />
        </Field>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-slate-700">Al llegar a la cuota</legend>
          <RadioCard
            name="ai-rule"
            value="GLOBAL"
            checked={rule === "GLOBAL"}
            onChange={() => setRule("GLOBAL")}
            label="Usar la regla global"
            hint="La que está configurada en Consumo de IA para todos los clientes."
          />
          {RULES.map((r) => (
            <RadioCard
              key={r}
              name="ai-rule"
              value={r}
              checked={rule === r}
              onChange={(v) => setRule(v as AiQuotaRule)}
              label={AI_RULE_LABEL[r]}
              hint={AI_RULE_HELP[r]}
            />
          ))}
        </fieldset>
        <CheckRow checked={paused} onChange={setPaused}>
          Pausar la IA de este cliente ahora (bloquea todas sus llamadas de IA hasta reanudarla)
        </CheckRow>
        <Field label="Nota interna (opcional)">
          <input className={inputClass} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <ErrorNote error={error} />
        <DialogActions busy={busy} onCancel={onClose} confirmLabel="Guardar cambios" />
      </form>
    </Modal>
  );
}
