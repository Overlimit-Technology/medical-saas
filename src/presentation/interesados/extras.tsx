"use client";

/**
 * Interesados, lo que se sumó en D-182: puntuación de oportunidades con reglas (y su distribución),
 * el contenido configurable de la tarjeta y las acciones rápidas de crear tarea y etiquetar.
 * Todo viaja por un contexto para no pasar props por el tablero completo.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import type { DoctorOption, Lead } from "@/domain/leads/entities/Lead";
import { useToast } from "@/presentation/common/dialogs";
import { SidePanel } from "@/presentation/ui";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import { DEFAULT_SCORE_RULES, leadScore, SCORE_BAND_TONE, SCORE_FIELD_LABEL, SCORE_FIELDS, SCORE_NEEDS_VALUE, scoreBand, type ScoreField, type ScoreRule } from "@/lib/crm/leadScore";
import { crmInput, Switch } from "@/presentation/crm/ui";
import { daysInStage, lastTouchAt } from "./leadInsights";

export type CardPrefs = { score: boolean; tags: boolean; owner: boolean; days: boolean };
const DEFAULT_PREFS: CardPrefs = { score: true, tags: false, owner: false, days: false };
const PREFS_KEY = "zensya.interesados.tarjeta";

type Ctx = {
  rules: ScoreRule[];
  prefs: CardPrefs;
  doctors: DoctorOption[];
  scoreOf: (l: Lead) => number;
  quickTask: (l: Lead) => Promise<void>;
  quickTag: (l: Lead, tag: string) => Promise<void>;
};
const LeadsExtras = createContext<Ctx | null>(null);
export const useLeadsExtras = () => useContext(LeadsExtras);

export function useLeadsExtrasState(doctors: DoctorOption[], onTagged: (id: string, tags: string[]) => void) {
  const toast = useToast();
  const [rules, setRules] = useState<ScoreRule[]>(DEFAULT_SCORE_RULES);
  const [prefs, setPrefsState] = useState<CardPrefs>(DEFAULT_PREFS);
  useEffect(() => {
    fetch("/api/crm/lead-score", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; items?: ScoreRule[] }) => j.ok && j.items && setRules(j.items))
      .catch(() => null);
    try {
      const raw = window.localStorage.getItem(PREFS_KEY);
      if (raw) setPrefsState({ ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<CardPrefs>) });
    } catch {
      /* sin almacenamiento */
    }
  }, []);
  const setPrefs = (p: CardPrefs) => {
    setPrefsState(p);
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(p));
    } catch {
      /* ignorar */
    }
  };
  const now = useMemo(() => new Date(), []);
  const scoreOf = useCallback(
    (l: Lead) =>
      leadScore(
        { channel: l.channel, priority: l.priority, tags: l.tags, email: l.email, phone: l.phone, estimatedBudget: l.estimatedBudget, lastTouch: lastTouchAt(l), createdAt: l.createdAt, aiTemperature: l.aiTemperature, converted: l.converted },
        rules,
        now,
      ),
    [rules, now],
  );
  const quickTask = useCallback(
    async (l: Lead) => {
      const res = await fetch("/api/tareas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: `Contactar a ${l.name || "interesado"}`, type: "CALL", dueDate: new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" }), leadId: l.id }),
      });
      if (!res.ok) return toast({ tone: "error", message: "No se pudo crear la tarea." });
      toast({ tone: "success", message: "Tarea para hoy creada en Seguimiento." });
    },
    [toast],
  );
  const quickTag = useCallback(
    async (l: Lead, tag: string) => {
      const t = tag.trim().slice(0, 40);
      if (!t || l.tags.includes(t)) return;
      const tags = [...l.tags, t];
      const res = await fetch(`/api/leads/${encodeURIComponent(l.id)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tags }) });
      if (!res.ok) return toast({ tone: "error", message: "No se pudo etiquetar." });
      onTagged(l.id, tags);
      toast({ tone: "success", message: `Etiqueta «${t}» agregada.` });
    },
    [toast, onTagged],
  );
  const value: Ctx = { rules, prefs, doctors, scoreOf, quickTask, quickTag };
  return { value, rules, setRules, prefs, setPrefs, scoreOf };
}

export function LeadsExtrasProvider({ value, children }: { value: Ctx; children: ReactNode }) {
  return <LeadsExtras.Provider value={value}>{children}</LeadsExtras.Provider>;
}

/** Línea extra de la tarjeta según lo que eligió la persona. */
export function CardExtras({ lead, now }: { lead: Lead; now: Date }) {
  const ctx = useLeadsExtras();
  if (!ctx) return null;
  const { prefs } = ctx;
  if (!prefs.score && !prefs.tags && !prefs.owner && !prefs.days) return null;
  const score = prefs.score ? ctx.scoreOf(lead) : 0;
  const owner = prefs.owner && lead.assignedDoctorId ? ctx.doctors.find((d) => d.id === lead.assignedDoctorId)?.name : null;
  const days = prefs.days ? daysInStage(lead, now) : 0;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px]">
      {prefs.score ? (
        <span className={cn("rounded-full px-1.5 py-px font-bold tabular-nums", SCORE_BAND_TONE[scoreBand(score)])} title="Puntuación de la oportunidad">
          {score} pts
        </span>
      ) : null}
      {prefs.days ? <span className={cn("rounded-full px-1.5 py-px", days > 14 ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-500")}>{days} d en etapa</span> : null}
      {owner ? <span className="max-w-[110px] truncate rounded-full bg-slate-100 px-1.5 py-px text-slate-600">{owner}</span> : null}
      {prefs.tags
        ? lead.tags.slice(0, 2).map((t) => (
            <span key={t} className="max-w-[90px] truncate rounded-full bg-accent-mist px-1.5 py-px text-accent-strong">
              {t}
            </span>
          ))
        : null}
    </div>
  );
}

// ─── Paneles ─────────────────────────────────────────────────────────────────
export function CardPanel({ open, prefs, onChange, onClose }: { open: boolean; prefs: CardPrefs; onChange: (p: CardPrefs) => void; onClose: () => void }) {
  const items: Array<[keyof CardPrefs, string, string]> = [
    ["score", "Puntuación", "Los puntos de la oportunidad según tus reglas"],
    ["days", "Días en la etapa", "Se marca en ámbar después de 14 días"],
    ["owner", "Responsable", "Quién lleva a este interesado"],
    ["tags", "Etiquetas", "Las dos primeras"],
  ];
  return (
    <SidePanel open={open} onClose={onClose} width={440} title="Contenido de la tarjeta" description="Siempre se ven el nombre, el canal, el último contacto, el próximo paso y el valor. Suma lo que te sirva.">
      <ul className="flex flex-col gap-1.5">
        {items.map(([k, label, hint]) => (
          <li key={k}>
            <label className="flex items-center gap-3 rounded-[14px] border border-slate-200/80 px-3.5 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-semibold text-slate-900">{label}</span>
                <span className="block text-[12px] text-slate-500">{hint}</span>
              </span>
              <Switch checked={prefs[k]} onChange={(v) => onChange({ ...prefs, [k]: v })} label={`Mostrar ${label}`} />
            </label>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[12px] text-slate-500">Se guarda en este navegador, para ti.</p>
    </SidePanel>
  );
}

const PRIORITY_OPTS = [
  ["urgent", "Urgente"],
  ["high", "Alta"],
  ["medium", "Media"],
  ["low", "Baja"],
];
const CHANNEL_OPTS = [
  ["whatsapp", "WhatsApp"],
  ["instagram", "Instagram"],
  ["facebook", "Facebook"],
  ["tiktok", "TikTok"],
  ["email", "Correo"],
  ["website", "Sitio web"],
];

export function ScorePanel({ open, rules, leads, scoreOf, onSaved, onClose }: { open: boolean; rules: ScoreRule[]; leads: Lead[]; scoreOf: (l: Lead) => number; onSaved: (r: ScoreRule[]) => void; onClose: () => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState<ScoreRule[]>(rules);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setDraft(rules);
  }, [open, rules]);
  const set = (i: number, patch: Partial<ScoreRule>) => setDraft((cur) => cur.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  // Distribución con las reglas que se están editando.
  const now = useMemo(() => new Date(), []);
  const bins = useMemo(() => {
    const b = Array.from({ length: 10 }, () => 0);
    for (const l of leads) {
      const s = leadScore(
        { channel: l.channel, priority: l.priority, tags: l.tags, email: l.email, phone: l.phone, estimatedBudget: l.estimatedBudget, lastTouch: lastTouchAt(l), createdAt: l.createdAt, aiTemperature: l.aiTemperature, converted: l.converted },
        draft,
        now,
      );
      b[Math.min(9, Math.floor(s / 10))]++;
    }
    return b;
  }, [leads, draft, now]);
  void scoreOf;
  const max = Math.max(1, ...bins);
  async function save(rulesToSave: ScoreRule[] | null) {
    setBusy(true);
    try {
      const res = await fetch("/api/crm/lead-score", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rules: rulesToSave }) });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; items?: ScoreRule[] } | null;
      if (!res.ok || !j?.ok || !j.items) throw new Error(j?.error || "No se pudieron guardar.");
      onSaved(j.items);
      toast({ tone: "success", message: "Reglas guardadas." });
      onClose();
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudieron guardar." });
    } finally {
      setBusy(false);
    }
  }
  return (
    <SidePanel
      open={open}
      onClose={onClose}
      width={600}
      title="Puntuación de oportunidades"
      description="Cada regla que se cumple suma o resta puntos; el total va de 0 a 100. Solo datos de contacto."
      footer={
        <>
          <button type="button" className={btnClass("ghost", "sm", "!h-9 mr-auto")} disabled={busy} onClick={() => void save(null)}>
            <RotateCcw className="h-4 w-4" /> Reglas de siempre
          </button>
          <button type="button" className={btnClass("primary", "sm", "!h-9")} disabled={busy} onClick={() => void save(draft)}>
            {busy ? "Guardando…" : "Guardar reglas"}
          </button>
        </>
      }
    >
      <section className="mb-5 rounded-[16px] bg-slate-50 p-4">
        <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Distribución actual ({leads.length})</p>
        <div className="flex h-24 items-end gap-1.5">
          {bins.map((n, i) => (
            <span key={i} className="group relative flex h-full flex-1 flex-col justify-end">
              <span className={cn("zs-col-grow block w-full rounded-t-[4px]", i >= 6 ? "bg-success" : i >= 3 ? "bg-amber-400" : "bg-slate-300")} style={{ height: `${n ? Math.max(6, (n / max) * 100) : 3}%`, animationDelay: `${i * 30}ms` } as CSSProperties} />
              <span className="pointer-events-none absolute -top-6 left-1/2 hidden -translate-x-1/2 rounded bg-slate-900 px-1.5 py-0.5 text-[11px] text-white group-hover:block">{n}</span>
            </span>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-slate-400">
          <span>0</span>
          <span>50</span>
          <span>100</span>
        </div>
      </section>
      <ul className="flex flex-col gap-1.5">
        {draft.map((r, i) => (
          <li key={r.id} className="zs-row-in flex items-center gap-2 rounded-[14px] border border-slate-200/80 bg-white p-2.5" style={{ "--k": i } as CSSProperties}>
            <select className={cn(crmInput, "!w-auto flex-1")} value={r.field} onChange={(e) => set(i, { field: e.target.value as ScoreField, value: "" })} aria-label="Regla">
              {SCORE_FIELDS.map((f) => (
                <option key={f} value={f}>
                  {SCORE_FIELD_LABEL[f]}
                </option>
              ))}
            </select>
            {SCORE_NEEDS_VALUE[r.field] ? (
              r.field === "priority" || r.field === "channel" ? (
                <select className={cn(crmInput, "!w-32")} value={r.value} onChange={(e) => set(i, { value: e.target.value })} aria-label="Valor">
                  <option value="">Elige…</option>
                  {(r.field === "priority" ? PRIORITY_OPTS : CHANNEL_OPTS).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              ) : (
                <input className={cn(crmInput, "!w-32")} value={r.value} inputMode={r.field === "tag" ? undefined : "numeric"} onChange={(e) => set(i, { value: e.target.value })} aria-label="Valor" placeholder={r.field === "tag" ? "Etiqueta" : "Número"} />
              )
            ) : null}
            <input
              className={cn(crmInput, "!w-20 text-right font-semibold", r.points < 0 ? "text-red-600" : "text-success")}
              type="number"
              min={-50}
              max={50}
              value={r.points}
              onChange={(e) => set(i, { points: Math.max(-50, Math.min(50, Number(e.target.value) || 0)) })}
              aria-label="Puntos"
            />
            <button type="button" aria-label="Quitar regla" onClick={() => setDraft((cur) => cur.filter((_, j) => j !== i))} className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
      {draft.length < 30 ? (
        <button type="button" className={btnClass("quiet", "sm", "!h-9 mt-3")} onClick={() => setDraft((cur) => [...cur, { id: `r${Date.now().toString(36)}`, field: "tag", value: "", points: 10 }])}>
          <Plus className="h-4 w-4" /> Agregar regla
        </button>
      ) : null}
    </SidePanel>
  );
}
