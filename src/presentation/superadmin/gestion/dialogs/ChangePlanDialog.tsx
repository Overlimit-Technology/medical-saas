"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Layers } from "lucide-react";
import type { PlanDto } from "@/server/super-admin/gestion/dto";
import { useToast } from "@/presentation/common/dialogs";
import Select from "@/presentation/common/Select";
import { api, clp } from "../../dashboard/format";
import { Field, Modal, inputClass } from "../../dashboard/ui";
import { formatTokens } from "../labels";
import { CheckRow, DialogActions, DialogIntro, ErrorNote, type ClinicRef } from "./DialogParts";

// Cambiar el plan de un cliente. No modifica los cobros ya generados; el precio del plan se aplica si se marca.
export default function ChangePlanDialog({
  clinic,
  onClose,
  onDone,
}: {
  clinic: ClinicRef & { planId: string | null; monthlyPrice: number | null };
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [plans, setPlans] = useState<PlanDto[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Empieza en el plan actual del cliente; "Cambiar plan" se habilita cuando se elige otro.
  const [planId, setPlanId] = useState(clinic.planId ?? "");
  const [applyPlanPrice, setApplyPlanPrice] = useState(true);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api<{ plans: PlanDto[] }>("/api/super-admin/plans")
      .then((res) => {
        if (!alive) return;
        // Planes activos, mas el actual del cliente aunque este desactivado (para mostrarlo como punto de partida).
        setPlans(res.plans.filter((p) => p.isActive || p.id === clinic.planId));
      })
      .catch((err) => alive && setLoadError(err instanceof Error ? err.message : "No se pudieron cargar los planes."));
    return () => {
      alive = false;
    };
  }, [clinic.planId]);

  const selected = plans?.find((p) => p.id === planId) ?? null;
  const changed = planId !== "" && planId !== clinic.planId;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planId) return setError("Elige un plan.");
    if (planId === clinic.planId) return setError("El cliente ya tiene ese plan.");
    setBusy(true);
    setError(null);
    try {
      await api(`/api/super-admin/clinics/${encodeURIComponent(clinic.id)}/action`, {
        method: "POST",
        json: { action: "change_plan", planId, applyPlanPrice, ...(note.trim() ? { note: note.trim() } : {}) },
      });
      toast({ message: `${clinic.name} cambió al plan ${selected?.name ?? ""}.`, tone: "success" });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cambiar el plan.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Cambiar plan de ${clinic.name}`} onClose={busy ? () => undefined : onClose}>
      <form onSubmit={submit} className="space-y-4">
        <DialogIntro icon={Layers}>
          El cambio rige desde ahora. Los cobros ya generados no cambian; el nuevo precio se usa desde el próximo cobro.
        </DialogIntro>

        {loadError && <ErrorNote error={loadError} />}
        {!loadError && plans === null && <p className="text-sm text-ink-2">Cargando planes...</p>}
        {plans !== null && plans.length === 0 && (
          <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
            No hay planes activos. Créalos primero en{" "}
            <Link href="/super-admin/planes" className="font-semibold underline">
              Planes
            </Link>
            .
          </p>
        )}
        {plans !== null && plans.length > 0 && (
          <>
            <div className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Nuevo plan</span>
              <Select
                ariaLabel="Nuevo plan"
                value={planId}
                onChange={setPlanId}
                placeholder="Elige un plan"
                options={plans.map((p) => ({
                  value: p.id,
                  label: p.id === clinic.planId ? `${p.name} (actual)` : p.name,
                  hint: clp(p.monthlyPrice),
                }))}
              />
            </div>
            {selected && (
              <dl className="grid grid-cols-3 gap-2 rounded-xl border border-line bg-surface-2 p-3 text-xs">
                <div>
                  <dt className="text-ink-2">Precio</dt>
                  <dd className="font-semibold text-ink">{clp(selected.monthlyPrice)}</dd>
                </div>
                <div>
                  <dt className="text-ink-2">Usuarios</dt>
                  <dd className="font-semibold text-ink">{selected.maxUsers ?? "Sin límite"}</dd>
                </div>
                <div>
                  <dt className="text-ink-2">Cuota de IA</dt>
                  <dd className="font-semibold text-ink">
                    {selected.aiMonthlyTokenQuota === null ? "Sin cuota" : formatTokens(selected.aiMonthlyTokenQuota)}
                  </dd>
                </div>
              </dl>
            )}
            {!changed && <p className="text-xs text-ink-2">Elige un plan distinto al actual para continuar.</p>}
            <CheckRow checked={applyPlanPrice} onChange={setApplyPlanPrice}>
              Usar el precio del plan
              {selected ? ` (${clp(selected.monthlyPrice)})` : ""}
              {clinic.monthlyPrice !== null ? `; hoy paga ${clp(clinic.monthlyPrice)}` : ""}
            </CheckRow>
            <Field label="Nota interna (opcional)">
              <input className={inputClass} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </>
        )}
        <ErrorNote error={error} />
        <DialogActions
          busy={busy}
          onCancel={onClose}
          confirmLabel="Cambiar plan"
          busyLabel="Cambiando..."
          disabled={!plans || plans.length === 0 || !changed}
        />
      </form>
    </Modal>
  );
}
