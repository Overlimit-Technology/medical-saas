"use client";

/** 2.7 · Formularios de Lead Ads de la página conectada: embudo y etapa, responsable y mapeo de campos. */
import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useToast } from "@/presentation/common/dialogs";
import { btnClass } from "@/presentation/ui/zs";
import { FIELD_TARGET_LABEL, targetFor, type FieldTarget } from "@/lib/crm/leadAds";
import { CrmHeader, Field, Section, Switch, crmInput } from "../ui";

type Option = { id: string; label: string };
type Form = {
  id: string;
  name: string;
  status: string;
  leads: number;
  questions: Array<{ key: string; label: string }>;
  config: { columnId: string | null; ownerUserId: string | null; fieldMap: Record<string, FieldTarget>; active: boolean };
};
type Data = { page: { id: string; name: string | null } | null; forms: Form[]; error: string | null; columns: Option[]; members: Option[] };

export default function LeadAdsSettings() {
  const toast = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/crm/lead-ads", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: Data & { ok: boolean; error?: string }) => setData(d.ok ? d : { page: null, forms: [], error: d.error ?? "No se pudo cargar.", columns: [], members: [] }))
      .catch(() => setData({ page: null, forms: [], error: "No se pudo cargar.", columns: [], members: [] }));
  }, []);
  useEffect(load, [load]);

  const patch = (id: string, change: Partial<Form["config"]>) =>
    setData((d) => (d ? { ...d, forms: d.forms.map((f) => (f.id === id ? { ...f, config: { ...f.config, ...change } } : f)) } : d));

  const save = async (form: Form) => {
    if (!data?.page) return;
    setSaving(form.id);
    try {
      const res = await fetch("/api/crm/lead-ads", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ formId: form.id, pageId: data.page.id, name: form.name, ...form.config }),
      });
      const j = (await res.json()) as { ok: boolean; error?: string };
      if (!j.ok) throw new Error(j.error ?? "No se pudo guardar.");
      toast({ tone: "success", message: `Guardado «${form.name}».` });
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo guardar." });
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <CrmHeader
        as="h2"
        title="Formularios de Facebook e Instagram"
        line={data?.page ? `Formularios de anuncios de la página ${data.page.name ?? data.page.id}. Cada lead llega a Interesados, se une al contacto si ya existe y dispara «Nuevo lead de Meta».` : "Formularios de anuncios de Facebook e Instagram."}
      />
      {!data ? <p className="text-sm text-slate-500">Cargando…</p> : null}
      {data?.error ? <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">{data.error}</p> : null}
      {data && !data.error && data.forms.length === 0 ? <p className="text-sm text-slate-500">La página no tiene formularios de Lead Ads. Créalos en el Administrador de anuncios de Meta.</p> : null}
      {data?.forms.map((form) => (
        <Section key={form.id} title={form.name} aside={<span className="text-[12.5px] text-slate-500">{form.leads.toLocaleString("es-CL")} leads recibidos</span>}>
          <div className="zs-glass flex flex-col gap-4 rounded-[20px] p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Embudo y etapa de entrada">
                <select className={crmInput} value={form.config.columnId ?? ""} onChange={(e) => patch(form.id, { columnId: e.target.value || null })}>
                  <option value="">Primera etapa del embudo principal</option>
                  {data.columns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Responsable">
                <select className={crmInput} value={form.config.ownerUserId ?? ""} onChange={(e) => patch(form.id, { ownerUserId: e.target.value || null })}>
                  <option value="">Sin responsable</option>
                  {data.members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {form.questions.length ? (
              <div>
                <p className="mb-2 text-[12.5px] font-medium text-slate-600">Dónde se guarda cada respuesta</p>
                <ul className="flex flex-col gap-2">
                  {form.questions.map((q) => (
                    <li key={q.key} className="grid items-center gap-2 sm:grid-cols-[1fr_200px]">
                      <span className="text-sm text-slate-700">{q.label}</span>
                      <select
                        aria-label={`Campo para «${q.label}»`}
                        className={crmInput}
                        value={targetFor(q.key, form.config.fieldMap)}
                        onChange={(e) => patch(form.id, { fieldMap: { ...form.config.fieldMap, [q.key]: e.target.value as FieldTarget } })}
                      >
                        {(Object.keys(FIELD_TARGET_LABEL) as FieldTarget[]).map((t) => (
                          <option key={t} value={t}>
                            {FIELD_TARGET_LABEL[t]}
                          </option>
                        ))}
                      </select>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Switch checked={form.config.active} onChange={(v) => patch(form.id, { active: v })} label="Traer los leads de este formulario" />
              <button type="button" className={btnClass("primary", "sm")} disabled={saving !== null} onClick={() => void save(form)}>
                {saving === form.id ? <Loader2 size={14} className="animate-spin" aria-hidden /> : null} Guardar
              </button>
            </div>
          </div>
        </Section>
      ))}
    </div>
  );
}
