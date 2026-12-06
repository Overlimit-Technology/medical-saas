"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button, Card, CardHeader, ErrorState, Field, Input, Select, SidePanel, SkeletonRows, formatCLP, useConfirm, useToast } from "@/presentation/ui";

type Rule = { id: string; doctorId: string; treatmentId: string | null; agreementId: string | null; kind: "PERCENT" | "AMOUNT"; value: number };
type Data = {
  rules: Rule[];
  treatments: Array<{ id: string; name: string }>;
  agreements: Array<{ id: string; name: string; active: boolean }>;
  doctors: Array<{ id: string; name: string }>;
};

const emptyForm = { doctorId: "", treatmentId: "", agreementId: "", kind: "PERCENT" as "PERCENT" | "AMOUNT", value: "" };

/**
 * GC03 · Reglas de comisión: por profesional, para una prestación o todas y, si se quiere, solo con un convenio.
 * Un profesional con reglas se liquida por sus comisiones de la caja; sin reglas, por lo cobrado menos la clínica.
 */
export default function CommissionRules() {
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState<Rule | "new" | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/payroll/commission-rules", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error();
      setData(json.data);
      setError(false);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const names = useMemo(
    () => ({
      doctor: new Map(data?.doctors.map((d) => [d.id, d.name])),
      treatment: new Map(data?.treatments.map((t) => [t.id, t.name])),
      agreement: new Map(data?.agreements.map((a) => [a.id, a.name])),
    }),
    [data],
  );

  const open = (rule?: Rule) => {
    setFormError(null);
    setForm(
      rule
        ? { doctorId: rule.doctorId, treatmentId: rule.treatmentId ?? "", agreementId: rule.agreementId ?? "", kind: rule.kind, value: String(rule.value) }
        : emptyForm,
    );
    setEditing(rule ?? "new");
  };

  const save = async () => {
    const value = Math.round(Number(form.value));
    if (!form.doctorId) return setFormError("Elige el profesional.");
    if (!Number.isFinite(value) || value <= 0) return setFormError("Escribe la comisión.");
    setSaving(true);
    setFormError(null);
    try {
      const id = editing && editing !== "new" ? editing.id : null;
      const res = await fetch(id ? `/api/payroll/commission-rules/${id}` : "/api/payroll/commission-rules", {
        method: id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ doctorId: form.doctorId, treatmentId: form.treatmentId || null, agreementId: form.agreementId || null, kind: form.kind, value }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) return setFormError(json?.error ?? "No se pudo guardar.");
      toast({ tone: "success", message: "Regla guardada. Se aplica a los cobros nuevos." });
      setEditing(null);
      void load();
    } finally {
      setSaving(false);
    }
  };

  const remove = async (rule: Rule) => {
    if (!(await confirm({ title: "¿Quitar esta regla?", message: "Los cobros ya hechos no cambian.", confirmLabel: "Quitar", tone: "danger" }))) return;
    const res = await fetch(`/api/payroll/commission-rules/${rule.id}`, { method: "DELETE" });
    if (!res.ok) return toast({ tone: "error", message: "No se pudo quitar la regla." });
    void load();
  };

  return (
    <Card>
      <CardHeader
        title="Reglas de comisión"
        description="Quien tiene reglas se liquida por sus comisiones de la caja (y no por el porcentaje de la clínica). La regla más específica manda: convenio y prestación, convenio, prestación, general."
        action={
          <Button size="sm" variant="ghost" icon={Plus} onClick={() => open()}>
            Agregar regla
          </Button>
        }
      />
      {error ? (
        <ErrorState compact onRetry={() => void load()} />
      ) : !data ? (
        <SkeletonRows rows={2} label="Cargando reglas" />
      ) : data.rules.length === 0 ? (
        <p className="text-sm text-ink-2">Sin reglas: todos se liquidan por lo cobrado menos el porcentaje de la clínica.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {data.rules
            .slice()
            .sort((a, b) => (names.doctor.get(a.doctorId) ?? "").localeCompare(names.doctor.get(b.doctorId) ?? "", "es"))
            .map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2 text-sm">
                <button type="button" className="min-w-0 text-left" onClick={() => open(r)}>
                  <span className="block font-medium text-ink">
                    {names.doctor.get(r.doctorId) ?? "Profesional"} · {r.kind === "PERCENT" ? `${r.value} %` : `${formatCLP(r.value)} por unidad`}
                  </span>
                  <span className="block text-[12.5px] text-ink-2">
                    {r.treatmentId ? (names.treatment.get(r.treatmentId) ?? "Prestación") : "Todas las prestaciones"}
                    {r.agreementId ? ` · solo con ${names.agreement.get(r.agreementId) ?? "convenio"}` : ""}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void remove(r)}
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-3 hover:text-danger"
                  aria-label="Quitar regla"
                >
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
        </ul>
      )}

      <SidePanel
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? "Nueva regla de comisión" : "Regla de comisión"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              Cancelar
            </Button>
            <Button onClick={() => void save()} loading={saving}>
              Guardar
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Profesional" required>
            <Select
              value={form.doctorId}
              onChange={(v) => setForm({ ...form, doctorId: v })}
              options={(data?.doctors ?? []).map((d) => ({ value: d.id, label: d.name }))}
              placeholder="Elige al profesional"
              ariaLabel="Profesional"
            />
          </Field>
          <Field label="Prestación" optional>
            <Select
              value={form.treatmentId}
              onChange={(v) => setForm({ ...form, treatmentId: v })}
              options={[{ value: "", label: "Todas las prestaciones" }, ...(data?.treatments ?? []).map((t) => ({ value: t.id, label: t.name }))]}
              ariaLabel="Prestación"
            />
          </Field>
          <Field label="Solo con convenio" optional hint="Para pagar distinto lo que se atiende por un convenio.">
            <Select
              value={form.agreementId}
              onChange={(v) => setForm({ ...form, agreementId: v })}
              options={[
                { value: "", label: "Cualquier cobro" },
                ...(data?.agreements ?? []).filter((a) => a.active || a.id === form.agreementId).map((a) => ({ value: a.id, label: a.name })),
              ]}
              ariaLabel="Convenio"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo">
              <Select
                value={form.kind}
                onChange={(v) => setForm({ ...form, kind: v as "PERCENT" | "AMOUNT" })}
                options={[
                  { value: "PERCENT", label: "% del cobro" },
                  { value: "AMOUNT", label: "Monto por unidad" },
                ]}
                ariaLabel="Tipo de comisión"
              />
            </Field>
            <Field label="Comisión">
              <Input
                inputMode="numeric"
                value={form.value}
                onChange={(e) => setForm({ ...form, value: e.target.value })}
                trailing={form.kind === "PERCENT" ? "%" : "$"}
              />
            </Field>
          </div>
          {formError ? (
            <p role="alert" className="rounded-xl bg-[var(--err-bg)] px-4 py-3 text-sm text-[var(--err-text)]">
              {formError}
            </p>
          ) : null}
        </div>
      </SidePanel>
    </Card>
  );
}
