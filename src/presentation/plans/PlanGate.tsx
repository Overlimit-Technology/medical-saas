"use client";

/**
 * PS03 · Plan de la sede en la interfaz: `usePlan()`, `useFeature(key)` y `<PlanGate>`, que muestra una tarjeta
 * amable «Disponible en Plus» cuando la funcionalidad no está en el plan. El servidor vuelve a revisar todo
 * (`requireFeature`); si el plan no se puede cargar, la interfaz no esconde nada.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { PLANS, featureRow, lowestPlanWith } from "@/lib/plans/catalog";
import type { Entitlements } from "@/lib/plans/entitlements";

export type PlanInfo = Entitlements & { usage: { professionals: number; supportUsers: number; boxes: number } | null };

const TTL_MS = 60_000;
let cached: { at: number; value: PlanInfo | null } | null = null;
let pending: Promise<PlanInfo | null> | null = null;

function fetchPlan(): Promise<PlanInfo | null> {
  if (cached && Date.now() - cached.at < TTL_MS) return Promise.resolve(cached.value);
  if (!pending) {
    pending = fetch("/api/plan", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; item?: PlanInfo }) => (j?.ok && j.item ? j.item : null))
      .catch(() => null)
      .then((value) => {
        cached = { at: Date.now(), value };
        pending = null;
        return value;
      });
  }
  return pending;
}

/** `undefined` mientras carga; `null` si no se pudo cargar. */
export function usePlan(): PlanInfo | null | undefined {
  const [plan, setPlan] = useState<PlanInfo | null | undefined>(() => (cached && Date.now() - cached.at < TTL_MS ? cached.value : undefined));
  useEffect(() => {
    let alive = true;
    void fetchPlan().then((p) => alive && setPlan(p));
    return () => {
      alive = false;
    };
  }, []);
  return plan;
}

export function useFeature(key: string) {
  const plan = usePlan();
  const value = plan?.features[key];
  return {
    loading: plan === undefined,
    // Sin plan cargado no se esconde nada: el servidor decide.
    allowed: plan ? value !== undefined && value !== false : true,
    scope: typeof value === "string" ? value : null,
    planName: plan?.planName ?? null,
    isAdmin: Boolean(plan?.usage),
  };
}

export function PlanUpsellCard({ feature, isAdmin, planName }: { feature: string; isAdmin: boolean; planName: string | null }) {
  const row = featureRow(feature);
  const needed = lowestPlanWith(feature);
  return (
    <div className="rounded-2xl border border-line bg-surface-2 p-5 text-sm">
      <div className="flex items-center gap-2 text-accent-strong">
        <Sparkles size={16} aria-hidden />
        <p className="font-semibold">Disponible en {needed ? PLANS[needed].name : "un plan superior"}</p>
      </div>
      <p className="mt-2 text-ink-2">
        {row?.label ?? "Esta función"} no está incluida en {planName ? `tu plan ${planName}` : "tu plan"}.{" "}
        {isAdmin ? "Puedes revisar lo que incluye cada plan y pedir el cambio." : "Pídele a administración que revise el plan de la sede."}
      </p>
      {isAdmin ? (
        <Link href="/configuracion/plan" className="mt-3 inline-block font-semibold text-accent-strong hover:underline">
          Ver planes
        </Link>
      ) : null}
    </div>
  );
}

/** Muestra el contenido si la funcionalidad está en el plan; si no, la tarjeta «Disponible en…». */
export function PlanGate({ feature, children }: { feature: string; children: React.ReactNode }) {
  const f = useFeature(feature);
  if (f.loading) return null;
  if (f.allowed) return <>{children}</>;
  return <PlanUpsellCard feature={feature} isAdmin={f.isAdmin} planName={f.planName} />;
}
