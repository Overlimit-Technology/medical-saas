"use client";

import { useCallback, useState } from "react";
import { Info, Layers, Plus } from "lucide-react";
import type { PlanDto } from "@/server/super-admin/gestion/dto";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { Badge, EmptyState, PageHeader } from "../SuperAdminPrimitives";
import { api, clp } from "../dashboard/format";
import { Field, Modal, RowMenu, btnPrimary, inputClass } from "../dashboard/ui";
import { CheckRow, DialogActions, DialogIntro, ErrorNote } from "./dialogs/DialogParts";
import { ErrorBox, LoadingRows, Panel, tableHead, td, th, useApiData } from "./GestionUi";
import { formatTokens } from "./labels";

const MAX_PRICE = 100_000_000;

/** Entero desde un campo de texto ("1.000.000" -> 1000000). "" -> null. */
function parseIntField(raw: string): number | null | "invalid" {
  const t = raw.replace(/[.\s$]/g, "");
  if (t === "") return null;
  const n = Number(t);
  return Number.isInteger(n) ? n : "invalid";
}

function PlanDialog({ plan, onClose, onDone }: { plan: PlanDto | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(plan?.name ?? "");
  const [description, setDescription] = useState(plan?.description ?? "");
  const [price, setPrice] = useState(plan ? String(plan.monthlyPrice) : "");
  const [maxUsers, setMaxUsers] = useState(plan?.maxUsers === null || plan?.maxUsers === undefined ? "" : String(plan.maxUsers));
  const [quota, setQuota] = useState(plan?.aiMonthlyTokenQuota === null || plan?.aiMonthlyTokenQuota === undefined ? "" : String(plan.aiMonthlyTokenQuota));
  const [isActive, setIsActive] = useState(plan?.isActive ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const n = name.trim();
    const p = parseIntField(price);
    const u = parseIntField(maxUsers);
    const q = parseIntField(quota);
    if (n.length < 2 || n.length > 60) return setError("El nombre debe tener entre 2 y 60 caracteres.");
    if (p === null || p === "invalid" || p < 0 || p > MAX_PRICE) return setError("El precio mensual debe ser un número entero de pesos (0 o más).");
    if (u === "invalid" || (u !== null && (u < 1 || u > 10_000))) return setError("El máximo de usuarios debe ser un número entre 1 y 10.000, o quedar vacío (sin límite).");
    if (q === "invalid" || (q !== null && q < 0)) return setError("La cuota de IA debe ser un número entero de tokens, o quedar vacía (sin cuota).");

    const body = {
      name: n,
      description: description.trim() || null,
      monthlyPrice: p,
      maxUsers: u,
      aiMonthlyTokenQuota: q,
      isActive,
    };
    setBusy(true);
    try {
      if (plan) {
        await api(`/api/super-admin/plans/${encodeURIComponent(plan.id)}`, { method: "PATCH", json: body });
        toast({ message: `Plan «${n}» actualizado.`, tone: "success" });
      } else {
        await api("/api/super-admin/plans", { method: "POST", json: body });
        toast({ message: `Plan «${n}» creado.`, tone: "success" });
      }
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el plan.");
    } finally {
      setBusy(false);
    }
  };

  const priceChanged = plan !== null && parseIntField(price) !== plan.monthlyPrice;

  return (
    <Modal title={plan ? `Editar plan ${plan.name}` : "Nuevo plan"} onClose={busy ? () => undefined : onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        <DialogIntro icon={Layers}>
          Los planes son el catálogo que eliges al crear un cliente o al cambiarle el plan. Define los valores reales: no hay precios predefinidos.
        </DialogIntro>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nombre">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required autoFocus />
          </Field>
          <Field label="Precio mensual (CLP)">
            <input className={inputClass} inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Ej.: 59990" required />
          </Field>
          <Field label="Máximo de usuarios" hint="Vacío = sin límite. En esta versión solo se informa; no bloquea.">
            <input className={inputClass} inputMode="numeric" value={maxUsers} onChange={(e) => setMaxUsers(e.target.value)} placeholder="Sin límite" />
          </Field>
          <Field label="Cuota mensual de IA (tokens)" hint="Vacío = sin cuota. Cada cliente puede tener la suya.">
            <input className={inputClass} inputMode="numeric" value={quota} onChange={(e) => setQuota(e.target.value)} placeholder="Sin cuota" />
          </Field>
        </div>
        <Field label="Descripción (opcional)">
          <textarea className={inputClass} rows={2} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <CheckRow checked={isActive} onChange={setIsActive}>
          Plan activo (se puede elegir al crear clientes o cambiar de plan)
        </CheckRow>
        {plan && plan.clinics > 0 && (
          <p className={`rounded-lg px-3 py-2 text-sm ${priceChanged ? "bg-warning-soft text-warning" : "bg-surface-2 text-ink-2"}`}>
            Cambiar el precio no cambia lo que pagan los {plan.clinics} {plan.clinics === 1 ? "cliente" : "clientes"} que ya tienen este plan. Para ajustarlos usa «Cambiar plan» en su ficha.
          </p>
        )}
        <ErrorNote error={error} />
        <DialogActions busy={busy} onCancel={onClose} confirmLabel={plan ? "Guardar cambios" : "Crear plan"} />
      </form>
    </Modal>
  );
}

// Planes (nav "Planes y modulos" del diseno): catalogo minimo. Sin borrado: un plan se desactiva.
export default function PlansManager() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useApiData<{ plans: PlanDto[] }>("/api/super-admin/plans?incluirInactivos=1");
  const [editing, setEditing] = useState<PlanDto | null | "new">(null);

  const done = useCallback(() => {
    setEditing(null);
    reload();
  }, [reload]);

  const toggleActive = async (plan: PlanDto) => {
    const deactivate = plan.isActive;
    const ok = await confirm({
      title: deactivate ? `¿Desactivar el plan ${plan.name}?` : `¿Activar el plan ${plan.name}?`,
      message: deactivate
        ? `No se podrá elegir para clientes nuevos ni en «Cambiar plan». ${plan.clinics > 0 ? `Los ${plan.clinics} ${plan.clinics === 1 ? "cliente que lo tiene lo conserva" : "clientes que lo tienen lo conservan"}, con su precio y cuota.` : ""}`
        : "Volverá a aparecer al crear clientes y al cambiar de plan.",
      confirmLabel: deactivate ? "Desactivar" : "Activar",
      tone: deactivate ? "danger" : "default",
    });
    if (!ok) return;
    try {
      await api(`/api/super-admin/plans/${encodeURIComponent(plan.id)}`, { method: "PATCH", json: { isActive: !deactivate } });
      toast({ message: `Plan «${plan.name}» ${deactivate ? "desactivado" : "activado"}.`, tone: "success" });
      reload();
    } catch (err) {
      toast({ message: err instanceof Error ? err.message : "No se pudo cambiar el plan.", tone: "error" });
    }
  };

  const plans = data?.plans ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Gestión"
        title="Planes"
        description="El catálogo de planes: precio mensual, máximo de usuarios y cuota de IA. Un plan no se borra: se desactiva."
        actions={
          <button type="button" className={btnPrimary} onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" />
            Nuevo plan
          </button>
        }
      />

      <div className="flex items-start gap-2 rounded-xl border border-cyan-200 bg-accent-soft px-4 py-3 text-sm text-ink">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent-strong" aria-hidden="true" />
        <p>
          Cambiar el precio de un plan <b>no</b> cambia lo que pagan los clientes que ya lo tienen: cada cliente guarda su propio precio
          mensual. Los cobros ya generados tampoco cambian.
        </p>
      </div>

      <Panel title="Planes" description={data ? `${plans.filter((p) => p.isActive).length} activos de ${plans.length}` : undefined}>
        {error ? (
          <ErrorBox message={error} onRetry={reload} />
        ) : loading && !data ? (
          <LoadingRows label="Cargando planes" />
        ) : plans.length === 0 ? (
          <EmptyState title="Todavía no hay planes">
            Crea los planes con sus precios reales. Mientras no existan, al crear un cliente puedes escribir el precio a mano.
          </EmptyState>
        ) : (
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <caption className="sr-only">Planes de suscripción</caption>
              <thead className={tableHead}>
                <tr>
                  <th scope="col" className={th}>Plan</th>
                  <th scope="col" className={`${th} text-right`}>Precio mensual</th>
                  <th scope="col" className={`${th} text-right`}>Máx. usuarios</th>
                  <th scope="col" className={`${th} text-right`}>Cuota de IA</th>
                  <th scope="col" className={`${th} text-right`}>Clientes</th>
                  <th scope="col" className={th}>Estado</th>
                  <th scope="col" className={`${th} text-right`}>Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {plans.map((p) => (
                  <tr key={p.id} className={p.isActive ? "" : "text-ink-3"}>
                    <td className={td}>
                      <span className={`font-semibold ${p.isActive ? "text-ink" : ""}`}>{p.name}</span>
                      {p.description && <p className="text-xs text-ink-2">{p.description}</p>}
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{clp(p.monthlyPrice)}</td>
                    <td className={`${td} text-right tabular-nums`}>{p.maxUsers ?? "Sin límite"}</td>
                    <td className={`${td} text-right tabular-nums`}>{p.aiMonthlyTokenQuota === null ? "Sin cuota" : `${formatTokens(p.aiMonthlyTokenQuota)} tokens`}</td>
                    <td className={`${td} text-right tabular-nums`}>{p.clinics}</td>
                    <td className={td}>{p.isActive ? <Badge tone="emerald">Activo</Badge> : <Badge tone="slate">Inactivo</Badge>}</td>
                    <td className={td}>
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setEditing(p)}
                          className="inline-flex items-center justify-center whitespace-nowrap rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition hover:bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                        >
                          Editar
                        </button>
                        <RowMenu
                          label={`Más acciones del plan ${p.name}`}
                          items={[{ label: p.isActive ? "Desactivar" : "Activar", danger: p.isActive, onClick: () => void toggleActive(p) }]}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {editing && <PlanDialog plan={editing === "new" ? null : editing} onClose={() => setEditing(null)} onDone={done} />}
    </div>
  );
}
