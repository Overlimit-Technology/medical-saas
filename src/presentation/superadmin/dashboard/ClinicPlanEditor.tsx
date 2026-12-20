"use client";

import { useCallback, useEffect, useState } from "react";
import { AI_MODULES, AI_MODULE_KEYS, FEATURES, PLANS, PLAN_KEYS, normalizePlanKey, planPriceLabel, type AiModuleKey, type PlanKey } from "@/lib/plans/catalog";
import type { Entitlements } from "@/lib/plans/entitlements";
import { api } from "./format";
import { Field, btnGhost, btnPrimary, inputClass } from "./ui";

type LimitOverrideKey = "professionalsMax" | "supportUsers" | "sites" | "boxes" | "receiptsPerMonth";
const LIMITS: Array<{ key: LimitOverrideKey; label: string }> = [
  { key: "professionalsMax", label: "Máx. profesionales" },
  { key: "supportUsers", label: "Usuarios de apoyo" },
  { key: "sites", label: "Sedes" },
  { key: "boxes", label: "Boxes" },
  { key: "receiptsPerMonth", label: "Boletas al mes" },
];

type Sub = {
  planKey: string;
  grandfathered: boolean;
  extraProfessionals: number;
  extraSites: number;
  aiModules: Record<string, number>;
  overrides: { limits?: Record<string, number | null>; features?: Record<string, boolean> };
  notes: string | null;
};
type View = { subscription: Sub | null; entitlements: Entitlements; usage: { professionals: number; supportUsers: number; boxes: number } };

/** Texto del campo de excepción de un tope: vacío = el del plan; «ilimitado» o un número. */
const limitText = (v: number | null | undefined) => (v === undefined ? "" : v === null ? "ilimitado" : String(v));

/**
 * PS03 · Plan de la sede para el super-admin: plan, «grandfathered», profesionales y sedes adicionales, módulos de
 * IA y excepciones (topes y funcionalidades). Guardar limpia la caché del plan de esa sede.
 */
export default function ClinicPlanEditor({ clinicId, onSaved }: { clinicId: string; onSaved: (message: string) => void }) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [plan, setPlan] = useState<PlanKey>("consulta");
  const [grandfathered, setGrandfathered] = useState(false);
  const [extraPros, setExtraPros] = useState("0");
  const [extraSites, setExtraSites] = useState("0");
  const [ai, setAi] = useState<Record<string, string>>({});
  const [limits, setLimits] = useState<Record<string, string>>({});
  const [features, setFeatures] = useState<Record<string, boolean>>({});
  const [newFeature, setNewFeature] = useState("");
  const [notes, setNotes] = useState("");

  const apply = (v: View) => {
    setView(v);
    const s = v.subscription;
    setPlan(normalizePlanKey(s?.planKey ?? v.entitlements.planKey) ?? "consulta");
    setGrandfathered(s ? s.grandfathered : v.entitlements.grandfathered);
    setExtraPros(String(s?.extraProfessionals ?? 0));
    setExtraSites(String(s?.extraSites ?? 0));
    setAi(Object.fromEntries(AI_MODULE_KEYS.map((k) => [k, String(s?.aiModules?.[k] ?? 0)])));
    setLimits(Object.fromEntries(LIMITS.map((l) => [l.key, limitText(s?.overrides?.limits?.[l.key])])));
    setFeatures({ ...(s?.overrides?.features ?? {}) });
    setNotes(s?.notes ?? "");
  };

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await api<{ item: View }>(`/api/super-admin/clinics/${encodeURIComponent(clinicId)}/subscription`);
      apply(r.item);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el plan.");
    }
  }, [clinicId]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const int = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN);
    const limitOverrides: Record<string, number | null> = {};
    for (const l of LIMITS) {
      const raw = (limits[l.key] ?? "").trim().toLowerCase();
      if (!raw) continue;
      if (raw === "ilimitado") limitOverrides[l.key] = null;
      else if (Number.isInteger(int(raw))) limitOverrides[l.key] = int(raw);
      else return setError(`«${l.label}»: escribe un número, «ilimitado» o déjalo vacío.`);
    }
    const aiModules: Record<string, number> = {};
    for (const k of AI_MODULE_KEYS) {
      const n = int(ai[k] ?? "0");
      if (!Number.isInteger(n)) return setError(`«${AI_MODULES[k].label}»: escribe un número entero.`);
      if (n > 0) aiModules[k] = n;
    }
    const pros = int(extraPros);
    const sites = int(extraSites);
    if (!Number.isInteger(pros) || !Number.isInteger(sites)) return setError("Los adicionales deben ser números enteros.");
    setSaving(true);
    try {
      const r = await api<{ item: View }>(`/api/super-admin/clinics/${encodeURIComponent(clinicId)}/subscription`, {
        method: "PUT",
        json: {
          planKey: plan,
          grandfathered,
          extraProfessionals: pros,
          extraSites: sites,
          aiModules,
          overrides: { limits: limitOverrides, features },
          notes: notes.trim() || null,
        },
      });
      apply(r.item);
      onSaved("Plan de la sede guardado.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el plan.");
    } finally {
      setSaving(false);
    }
  };

  const ent = view?.entitlements;
  const fmt = (v: number | null) => (v === null ? "ilimitado" : String(v));
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-ink">Plan, adicionales y excepciones</h3>
      {!view && !error ? <p className="text-sm text-ink-2">Cargando...</p> : null}
      {ent && view ? (
        <p className="mb-3 rounded-lg border border-line px-3 py-2 text-xs text-ink-2">
          Hoy: {ent.planName}
          {ent.grandfathered ? " (conserva todo)" : ""} · profesionales {view.usage.professionals} de {fmt(ent.limits.professionalsMax)} · apoyo{" "}
          {view.usage.supportUsers} de {fmt(ent.limits.supportUsers)} · boxes {view.usage.boxes} de {fmt(ent.limits.boxes)} · sedes {fmt(ent.limits.sites)}
        </p>
      ) : null}
      {view ? (
        <form onSubmit={save} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Plan">
              <select className={inputClass} value={plan} onChange={(e) => setPlan(e.target.value as PlanKey)}>
                {PLAN_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {PLANS[k].name} ({planPriceLabel(PLANS[k])})
                  </option>
                ))}
              </select>
            </Field>
            <label className="mt-6 flex items-start gap-2 text-sm text-ink">
              <input type="checkbox" checked={grandfathered} onChange={(e) => setGrandfathered(e.target.checked)} className="mt-1" />
              <span>Sede anterior a los planes: conserva todo</span>
            </label>
            <Field label="Profesionales adicionales">
              <input className={inputClass} inputMode="numeric" value={extraPros} onChange={(e) => setExtraPros(e.target.value)} />
            </Field>
            <Field label="Sedes adicionales">
              <input className={inputClass} inputMode="numeric" value={extraSites} onChange={(e) => setExtraSites(e.target.value)} />
            </Field>
          </div>

          <p className="text-xs font-semibold text-ink-2">Módulos de IA (cantidad; 0 = no contratado)</p>
          <div className="grid grid-cols-2 gap-3">
            {AI_MODULE_KEYS.map((k: AiModuleKey) => (
              <Field key={k} label={`${AI_MODULES[k].label} · ${AI_MODULES[k].soon ? "próximamente" : `por ${AI_MODULES[k].unit}`}`}>
                <input
                  className={inputClass}
                  inputMode="numeric"
                  value={ai[k] ?? "0"}
                  disabled={AI_MODULES[k].soon}
                  onChange={(e) => setAi({ ...ai, [k]: e.target.value })}
                />
              </Field>
            ))}
          </div>

          <p className="text-xs font-semibold text-ink-2">Excepciones de topes (vacío = el del plan; un número o «ilimitado»)</p>
          <div className="grid grid-cols-2 gap-3">
            {LIMITS.map((l) => (
              <Field key={l.key} label={l.label}>
                <input
                  className={inputClass}
                  value={limits[l.key] ?? ""}
                  onChange={(e) => setLimits({ ...limits, [l.key]: e.target.value })}
                  placeholder="del plan"
                />
              </Field>
            ))}
          </div>

          <p className="text-xs font-semibold text-ink-2">Excepciones de funcionalidades</p>
          <ul className="space-y-1 text-sm">
            {Object.entries(features).map(([k, on]) => (
              <li key={k} className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-1.5">
                <span className="text-ink">{FEATURES.find((f) => f.key === k)?.label ?? k}{FEATURES.find((f) => f.key === k)?.soon ? " · próximamente" : ""}</span>
                <span className="flex items-center gap-2">
                  <select
                    className={inputClass}
                    value={on ? "on" : "off"}
                    onChange={(e) => setFeatures({ ...features, [k]: e.target.value === "on" })}
                    aria-label="Activar o quitar"
                  >
                    <option value="on">Activada</option>
                    <option value="off">Quitada</option>
                  </select>
                  <button
                    type="button"
                    className={btnGhost}
                    onClick={() => {
                      const next = { ...features };
                      delete next[k];
                      setFeatures(next);
                    }}
                  >
                    Quitar
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <select className={inputClass} value={newFeature} onChange={(e) => setNewFeature(e.target.value)} aria-label="Funcionalidad">
              <option value="">Agregar excepción…</option>
              {FEATURES.filter((f) => !(f.key in features)).map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                  {f.soon ? " (próximamente)" : ""}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={btnGhost}
              disabled={!newFeature}
              onClick={() => {
                setFeatures({ ...features, [newFeature]: true });
                setNewFeature("");
              }}
            >
              Agregar
            </button>
          </div>

          <Field label="Nota interna">
            <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
          </Field>
          {error ? (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              {error}
            </p>
          ) : null}
          <button type="submit" className={btnPrimary} disabled={saving}>
            {saving ? "Guardando..." : "Guardar plan"}
          </button>
        </form>
      ) : error ? (
        <p className="text-sm text-danger">{error}</p>
      ) : null}
    </section>
  );
}
