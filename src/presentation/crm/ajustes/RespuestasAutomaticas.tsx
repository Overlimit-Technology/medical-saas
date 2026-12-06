"use client";

/** Configura las respuestas automáticas de la bandeja: palabras clave y respuesta fuera de horario. */
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useToast } from "@/presentation/common/dialogs";
import { btnClass } from "@/presentation/ui/zs";
import { CrmHeader, Field, Section, Switch, crmArea, crmInput } from "../ui";
import ComentariosInstagram from "./ComentariosInstagram";

type Keyword = { keyword: string; reply: string };
type Config = { keywords: Keyword[]; afterHours: { enabled: boolean; from: string; to: string; reply: string } };

const EMPTY: Config = { keywords: [], afterHours: { enabled: false, from: "09:00", to: "19:00", reply: "" } };

export default function RespuestasAutomaticas() {
  const toast = useToast();
  const [cfg, setCfg] = useState<Config>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/crm/auto-replies")
      .then((r) => r.json())
      .then((d: { config?: Config | null }) => {
        if (d.config) setCfg(d.config);
      })
      .catch(() => toast({ tone: "error", message: "No se pudo cargar la configuración." }))
      .finally(() => setLoading(false));
  }, [toast]);

  function setKeyword(i: number, patch: Partial<Keyword>) {
    setCfg((c) => ({ ...c, keywords: c.keywords.map((k, j) => (j === i ? { ...k, ...patch } : k)) }));
  }

  async function save() {
    setSaving(true);
    try {
      const res = await fetch("/api/crm/auto-replies", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cfg) });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) throw new Error(data?.error || "No se pudo guardar.");
      toast({ tone: "success", message: "Respuestas automáticas guardadas." });
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo guardar." });
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="p-6 text-sm text-slate-500">Cargando…</p>;

  return (
    <div className="mx-auto flex max-w-[860px] flex-col gap-2 p-4">
      <CrmHeader
        title="Respuestas automáticas"
        line="Una palabra clave o el horario fuera de atención responde solo. Máximo una respuesta cada 10 minutos por conversación."
        actions={<button type="button" disabled={saving} onClick={save} className={btnClass("primary", "sm", "!h-9")}>{saving ? "Guardando…" : "Guardar"}</button>}
      />

      <Section title="Palabras clave" aside={<button type="button" className={btnClass("quiet", "sm", "!h-9")} onClick={() => setCfg((c) => ({ ...c, keywords: [...c.keywords, { keyword: "", reply: "" }] }))}><Plus className="h-4 w-4" /> Agregar</button>}>
        {cfg.keywords.length === 0 ? <p className="text-[13px] text-slate-500">Aún no hay palabras clave.</p> : null}
        <ul className="flex flex-col gap-3">
          {cfg.keywords.map((k, i) => (
            <li key={i} className="grid gap-2 rounded-[14px] border border-slate-200/70 bg-white p-3 md:grid-cols-[1fr_2fr_auto]">
              <Field label="Si el mensaje dice">
                <input className={crmInput} value={k.keyword} maxLength={60} onChange={(e) => setKeyword(i, { keyword: e.target.value })} />
              </Field>
              <Field label="Responder">
                <textarea className={crmArea} rows={2} maxLength={1000} value={k.reply} onChange={(e) => setKeyword(i, { reply: e.target.value })} />
              </Field>
              <button type="button" aria-label="Quitar" className="self-end text-slate-400 hover:text-red-600" onClick={() => setCfg((c) => ({ ...c, keywords: c.keywords.filter((_, j) => j !== i) }))}>
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Fuera de horario">
        <Switch label="Responder fuera de horario" checked={cfg.afterHours.enabled} onChange={(v) => setCfg((c) => ({ ...c, afterHours: { ...c.afterHours, enabled: v } }))} />
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Field label="Abre (hora de Chile)"><input type="time" className={crmInput} value={cfg.afterHours.from} onChange={(e) => setCfg((c) => ({ ...c, afterHours: { ...c.afterHours, from: e.target.value } }))} /></Field>
          <Field label="Cierra (hora de Chile)"><input type="time" className={crmInput} value={cfg.afterHours.to} onChange={(e) => setCfg((c) => ({ ...c, afterHours: { ...c.afterHours, to: e.target.value } }))} /></Field>
        </div>
        <Field label="Mensaje fuera de horario" className="mt-3">
          <textarea className={crmArea} rows={2} maxLength={1000} value={cfg.afterHours.reply} onChange={(e) => setCfg((c) => ({ ...c, afterHours: { ...c.afterHours, reply: e.target.value } }))} />
        </Field>
      </Section>
      <ComentariosInstagram />
    </div>
  );
}
