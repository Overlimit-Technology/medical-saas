"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Select from "@/presentation/common/Select";
import { useToast } from "@/presentation/common/dialogs";

// Plantillas de WhatsApp de la sede (Configuracion > CRM): lista con estado de aprobacion y creacion de nuevas.
// Solo ADMIN puede crear (el servidor lo exige); los demas roles ven la lista en la bandeja al enviar.

type Template = {
  id: string | null;
  name: string;
  status: "APPROVED" | "PENDING" | "REJECTED" | "PAUSED" | "DISABLED" | "OTHER";
  statusLabel: string;
  category: string;
  categoryLabel: string;
  language: string;
  body: string;
  variableCount: number;
  rejectedReason: string | null;
};

const STATUS_STYLES: Record<Template["status"], string> = {
  APPROVED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  REJECTED: "bg-rose-50 text-rose-700 border-rose-200",
  PAUSED: "bg-slate-50 text-slate-600 border-slate-200",
  DISABLED: "bg-slate-50 text-slate-600 border-slate-200",
  OTHER: "bg-slate-50 text-slate-600 border-slate-200",
};

function variableCount(body: string) {
  return new Set(Array.from(body.matchAll(/\{\{(\d+)\}\}/g)).map((m) => m[1])).size;
}

export default function WhatsAppTemplatesCard() {
  const toast = useToast();
  const [items, setItems] = useState<Template[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<"UTILITY" | "MARKETING">("UTILITY");
  const [language, setLanguage] = useState<"es" | "es_CL">("es");
  const [body, setBody] = useState("");
  const [examples, setExamples] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async (fresh = false) => {
    setRefreshing(true);
    try {
      const res = await fetch(`/api/chat-meta/templates${fresh ? "?fresh=1" : ""}`, { credentials: "include", cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? "No se pudieron cargar las plantillas.");
      setItems(data.items as Template[]);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar las plantillas.");
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const count = useMemo(() => variableCount(body), [body]);
  useEffect(() => {
    setExamples((current) => Array.from({ length: count }, (_, i) => current[i] ?? ""));
  }, [count]);

  function reset() {
    setName("");
    setBody("");
    setExamples([]);
    setCategory("UTILITY");
    setLanguage("es");
    setFormError(null);
  }

  async function create() {
    setSaving(true);
    setFormError(null);
    try {
      const res = await fetch("/api/chat-meta/templates", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, category, language, body, examples }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? "No se pudo crear la plantilla.");
      toast({ message: "Plantilla enviada a Meta para revision.", tone: "success" });
      reset();
      setCreating(false);
      await load(true);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "No se pudo crear la plantilla.");
    } finally {
      setSaving(false);
    }
  }

  const inputClass =
    "mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700 outline-none focus:border-[#19b3bc] focus:bg-white";

  return (
    <section className="rounded-[28px] border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Plantillas de WhatsApp</h3>
          <p className="text-xs text-slate-500">
            Mensajes aprobados por Meta para escribir a un paciente fuera de las 24 horas. Meta revisa cada plantilla nueva.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={refreshing}
            className="rounded-2xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            {refreshing ? "Actualizando..." : "Actualizar estado"}
          </button>
          {!creating && (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="rounded-2xl bg-[#19b3bc] px-4 py-2 text-sm font-medium text-white hover:bg-[#159ea7]"
            >
              Nueva plantilla
            </button>
          )}
        </div>
      </div>

      {error && <p className="mb-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}

      {creating && (
        <div className="mb-4 space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block sm:col-span-3">
              <span className="text-xs font-medium text-slate-600">Nombre (minusculas, numeros y guion bajo)</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"))}
                placeholder="recordatorio_cita"
                maxLength={120}
                className={inputClass}
              />
            </label>
            <div>
              <span className="text-xs font-medium text-slate-600">Categoria</span>
              <Select
                value={category}
                onChange={(value) => setCategory(value as "UTILITY" | "MARKETING")}
                options={[
                  { value: "UTILITY", label: "Utilidad", hint: "recordatorios" },
                  { value: "MARKETING", label: "Marketing", hint: "promociones" },
                ]}
                wrapperClassName="mt-1"
              />
            </div>
            <div>
              <span className="text-xs font-medium text-slate-600">Idioma</span>
              <Select
                value={language}
                onChange={(value) => setLanguage(value as "es" | "es_CL")}
                options={[
                  { value: "es", label: "Espanol" },
                  { value: "es_CL", label: "Espanol (Chile)" },
                ]}
                wrapperClassName="mt-1"
              />
            </div>
          </div>
          <label className="block">
            <span className="text-xs font-medium text-slate-600">
              Mensaje. Usa {"{{1}}"}, {"{{2}}"}... para datos variables (no al inicio ni al final)
            </span>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={4}
              maxLength={1024}
              placeholder="Hola {{1}}, te recordamos tu cita en {{2}} el {{3}}."
              className={`${inputClass} resize-none`}
            />
            <span className="text-[11px] text-slate-400">{body.length}/1024</span>
          </label>
          {count > 0 && (
            <div className="grid gap-2 sm:grid-cols-2">
              {examples.map((value, index) => (
                <label key={index} className="block">
                  <span className="text-xs text-slate-500">Ejemplo para {`{{${index + 1}}}`} (Meta lo exige para revisar)</span>
                  <input
                    value={value}
                    maxLength={200}
                    onChange={(e) => setExamples((current) => current.map((item, i) => (i === index ? e.target.value : item)))}
                    className={inputClass}
                  />
                </label>
              ))}
            </div>
          )}
          {formError && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
              {formError}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void create()}
              disabled={saving || !name || !body.trim()}
              className="rounded-2xl bg-[#19b3bc] px-4 py-2 text-sm font-medium text-white hover:bg-[#159ea7] disabled:cursor-not-allowed disabled:bg-[#19b3bc]/45"
            >
              {saving ? "Enviando a Meta..." : "Crear y enviar a revision"}
            </button>
            <button
              type="button"
              onClick={() => {
                reset();
                setCreating(false);
              }}
              disabled={saving}
              className="rounded-2xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-white disabled:opacity-50"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {!items && !error && <p className="text-sm text-slate-400">Cargando plantillas...</p>}
      {items && items.length === 0 && (
        <p className="rounded-2xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">
          Aun no hay plantillas. Crea la primera para poder escribir fuera de las 24 horas.
        </p>
      )}
      <ul className="space-y-2">
        {items?.map((template) => (
          <li key={`${template.name}-${template.language}`} className="rounded-2xl border border-slate-200 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-slate-800">{template.name}</span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">
                  {template.categoryLabel} · {template.language}
                </span>
              </div>
              <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${STATUS_STYLES[template.status]}`}>
                {template.statusLabel}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">{template.body}</p>
            {template.rejectedReason && (
              <p className="mt-1 text-[11px] text-rose-600">Motivo del rechazo: {template.rejectedReason}</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
