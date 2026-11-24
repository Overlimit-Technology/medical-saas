"use client";

import { useEffect, useState } from "react";
import type { AiQuotaDto, ClientProfileDto } from "@/server/super-admin/gestion/dto";
import { api } from "../dashboard/format";
import { Modal } from "../dashboard/ui";
import AdjustAiQuotaDialog from "./dialogs/AdjustAiQuotaDialog";
import { ErrorNote, type ClinicRef } from "./dialogs/DialogParts";
import ReactivateClientDialog from "./dialogs/ReactivateClientDialog";
import RecordPaymentDialog from "./dialogs/RecordPaymentDialog";
import { LoadingRows } from "./GestionUi";

/**
 * Accion sobre un cliente lanzada desde Resumen, Cobranza o Consumo de IA. Si faltan datos para el dialogo
 * (cuota de IA, proximo cobro, periodo a pagar), se leen de la ficha del cliente antes de abrirlo.
 */
export type ClientAction =
  | { kind: "payment"; clinic: ClinicRef; period?: string; amount?: number; suspended?: boolean }
  | { kind: "reactivate"; clinic: ClinicRef; nextChargeDueDate?: string | null }
  | { kind: "ai"; clinic: ClinicRef; ai?: AiQuotaDto };

function needsProfile(action: ClientAction) {
  if (action.kind === "payment") return action.period === undefined;
  if (action.kind === "reactivate") return action.nextChargeDueDate === undefined;
  return action.ai === undefined;
}

/** Completa la accion con los datos de la ficha (GET /api/super-admin/clinics/[id]). */
function completeFromProfile(action: ClientAction, profile: ClientProfileDto): ClientAction {
  const next = profile.subscription.nextCharge;
  if (action.kind === "payment") {
    return {
      ...action,
      period: next ? next.dueDate.slice(0, 7) : undefined,
      amount: action.amount ?? next?.amount ?? profile.subscription.monthlyPrice ?? undefined,
      suspended: action.suspended ?? !profile.clinic.isActive,
    };
  }
  if (action.kind === "reactivate") {
    const future = next?.chargeId && Date.parse(next.dueDate) > Date.now() ? next.dueDate : null;
    return { ...action, nextChargeDueDate: future };
  }
  return { ...action, ai: profile.ai };
}

export default function ClientActionHost({
  action,
  onClose,
  onDone,
}: {
  action: ClientAction;
  onClose: () => void;
  onDone: () => void;
}) {
  const [ready, setReady] = useState<ClientAction | null>(needsProfile(action) ? null : action);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!needsProfile(action)) {
      setReady(action);
      return;
    }
    let alive = true;
    setReady(null);
    setError(null);
    api<{ profile: ClientProfileDto | null }>(`/api/super-admin/clinics/${encodeURIComponent(action.clinic.id)}`)
      .then((res) => {
        if (!alive) return;
        if (!res.profile) throw new Error("No se pudo leer la ficha del cliente.");
        setReady(completeFromProfile(action, res.profile));
      })
      .catch((err) => alive && setError(err instanceof Error ? err.message : "No se pudo leer la ficha del cliente."));
    return () => {
      alive = false;
    };
  }, [action]);

  if (!ready) {
    return (
      <Modal title={action.clinic.name} onClose={onClose}>
        {error ? <ErrorNote error={error} /> : <LoadingRows rows={3} label="Cargando datos del cliente" />}
      </Modal>
    );
  }

  if (ready.kind === "payment") {
    return (
      <RecordPaymentDialog
        clinic={ready.clinic}
        defaultPeriod={ready.period}
        defaultAmount={ready.amount}
        suspended={ready.suspended}
        onClose={onClose}
        onDone={onDone}
      />
    );
  }
  if (ready.kind === "reactivate") {
    return (
      <ReactivateClientDialog
        clinic={{ ...ready.clinic, nextChargeDueDate: ready.nextChargeDueDate ?? null }}
        onClose={onClose}
        onDone={onDone}
      />
    );
  }
  return ready.ai ? <AdjustAiQuotaDialog clinic={ready.clinic} ai={ready.ai} onClose={onClose} onDone={onDone} /> : null;
}
