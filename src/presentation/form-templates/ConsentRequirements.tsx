"use client";

import { useEffect, useState } from "react";
import { Link2 } from "lucide-react";
import { Button, useToast } from "@/presentation/ui";

type Option = { id: string; name: string };

/**
 * PA04 · «Se pide en»: tratamientos y tipos de atención que exigen este consentimiento. Con eso la cita muestra si
 * falta firmarlo y la atención no se inicia sin él.
 */
export default function ConsentRequirements({ templateId, canEdit }: { templateId: string; canEdit: boolean }) {
  const toast = useToast();
  const [treatments, setTreatments] = useState<Option[]>([]);
  const [types, setTypes] = useState<Option[]>([]);
  const [selT, setSelT] = useState<Set<string>>(new Set());
  const [selA, setSelA] = useState<Set<string>>(new Set());
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    void Promise.all([
      fetch("/api/treatments", { cache: "no-store" }).then((r) => r.json()).catch(() => null),
      fetch("/api/attention-types", { cache: "no-store" }).then((r) => r.json()).catch(() => null),
      fetch(`/api/form-templates/${templateId}/consent-requirements`, { cache: "no-store" }).then((r) => r.json()).catch(() => null),
    ]).then(([t, a, req]) => {
      if (!alive) return;
      setTreatments(((t?.items ?? []) as { id: string; name: string }[]).map((x) => ({ id: x.id, name: x.name })));
      setTypes(((a?.item?.types ?? []) as { key: string; name: string }[]).map((x) => ({ id: x.key, name: x.name })));
      setSelT(new Set(req?.treatmentIds ?? []));
      setSelA(new Set(req?.attentionTypeKeys ?? []));
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [templateId]);

  const toggle = (set: Set<string>, id: string, update: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    update(next);
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/form-templates/${templateId}/consent-requirements`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ treatmentIds: Array.from(selT), attentionTypeKeys: Array.from(selA) }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo guardar.");
      toast({ tone: "success", message: "Guardado: las citas con esos tratamientos o tipos de atención pedirán este consentimiento." });
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo guardar." });
    } finally {
      setSaving(false);
    }
  };

  const list = (title: string, options: Option[], sel: Set<string>, update: (s: Set<string>) => void, empty: string) => (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-3">{title}</legend>
      {options.length ? (
        <div className="flex max-h-48 flex-col gap-1 overflow-y-auto pr-1">
          {options.map((o) => (
            <label key={o.id} className="flex items-center gap-2 text-sm text-ink-2">
              <input type="checkbox" disabled={!canEdit} checked={sel.has(o.id)} onChange={() => toggle(sel, o.id, update)} className="h-4 w-4 accent-[var(--accent)]" />
              <span className="truncate">{o.name}</span>
            </label>
          ))}
        </div>
      ) : (
        <p className="text-xs text-ink-3">{empty}</p>
      )}
    </fieldset>
  );

  return (
    <section aria-label="Se pide en" className="rounded-xl border border-line p-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
        <Link2 className="h-4 w-4 text-ink-3" aria-hidden /> Se pide en
      </h3>
      <p className="mt-1 text-xs text-ink-3">La cita muestra si falta firmarlo (por enlace o en tableta) y la atención no se inicia sin él.</p>
      {!loaded ? (
        <p className="mt-2 text-xs text-ink-3">Cargando…</p>
      ) : (
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {list("Tratamientos", treatments, selT, setSelT, "No hay tratamientos en el catálogo.")}
          {list("Tipos de atención", types, selA, setSelA, "No hay tipos de atención.")}
        </div>
      )}
      {canEdit && loaded ? (
        <Button size="sm" variant="secondary" className="mt-3" loading={saving} onClick={() => void save()}>
          Guardar «Se pide en»
        </Button>
      ) : null}
    </section>
  );
}
