"use client";

/** Campos de cada nodo del lienzo: disparador, acciones, condición y división (D-177). */
import { AlertTriangle } from "lucide-react";
import { cn } from "@/presentation/ui/cn";
import {
  CONDITION_FIELDS,
  CONDITION_LABEL,
  CONDITION_NEEDS_VALUE,
  defaultTrigger,
  PRIORITIES,
  PRIORITY_LABEL,
  TASK_TYPE_LABEL,
  TRIGGER_LABEL,
  TRIGGER_TYPES,
  type FlowCondition,
  type FlowStep,
  type FlowTrigger,
} from "@/lib/crm/flows";
import { crmArea, crmField, crmInput, Field } from "../../ui";
import { CHANNELS, type Refs } from "../meta";

type Opt = { id: string; label: string };

export function OptionSelect({ value, onChange, options, empty, label }: { value: string; onChange: (v: string) => void; options: Opt[]; empty: string; label: string }) {
  return (
    <select className={crmInput} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      <option value="">{empty}</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function TriggerFields({ trigger: t, refs, onChange }: { trigger: FlowTrigger; refs: Refs; onChange: (t: FlowTrigger) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <Field label="Cuando">
        <select className={crmInput} value={t.type} onChange={(e) => onChange(defaultTrigger(e.target.value as FlowTrigger["type"]))}>
          {TRIGGER_TYPES.map((x) => (
            <option key={x} value={x}>
              {TRIGGER_LABEL[x]}
            </option>
          ))}
        </select>
      </Field>
      {t.type === "lead_created" ? (
        <Field label="Canal">
          <OptionSelect label="Canal" value={t.channel ?? ""} onChange={(v) => onChange({ ...t, channel: v || null })} options={CHANNELS} empty="De cualquier canal" />
        </Field>
      ) : null}
      {t.type === "form_submitted" ? (
        <Field label="Formulario">
          <OptionSelect label="Formulario" value={t.formId ?? ""} onChange={(v) => onChange({ ...t, formId: v || null })} options={refs.forms} empty="Cualquier formulario" />
        </Field>
      ) : null}
      {t.type === "meta_lead" ? (
        <Field label="Formulario de Meta">
          <OptionSelect label="Formulario de Meta" value={t.formId ?? ""} onChange={(v) => onChange({ ...t, formId: v || null })} options={refs.metaForms ?? []} empty="Cualquier formulario de Meta" />
        </Field>
      ) : null}
      {t.type === "stage_changed" ? (
        <Field label="Etapa">
          <OptionSelect label="Etapa" value={t.columnId ?? ""} onChange={(v) => onChange({ ...t, columnId: v })} options={refs.columns} empty="Elige la etapa…" />
        </Field>
      ) : null}
      {t.type === "lead_idle" ? (
        <Field label="Días sin movimiento">
          <input className={crmInput} type="number" min={1} max={90} value={t.days ?? 7} onChange={(e) => onChange({ ...t, days: Math.max(1, Math.min(90, Number(e.target.value) || 1)) })} />
        </Field>
      ) : null}
      {t.type === "tag_added" ? (
        <Field label="Etiqueta">
          <input className={crmInput} maxLength={40} value={t.tag ?? ""} placeholder="Ej.: Quiere hora" onChange={(e) => onChange({ ...t, tag: e.target.value })} />
        </Field>
      ) : null}
      {t.type === "message_received" ? (
        <Field label="Canal">
          <OptionSelect label="Canal" value={t.channel ?? ""} onChange={(v) => onChange({ ...t, channel: v || null })} options={CHANNELS} empty="Cualquier canal" />
        </Field>
      ) : null}
      {t.type === "email_engaged" ? (
        <>
          <Field label="Cuando">
            <select className={crmInput} value={t.event} onChange={(e) => onChange({ ...t, event: e.target.value as "opened" | "clicked" })}>
              <option value="opened">Abre el correo</option>
              <option value="clicked">Hace clic en el correo</option>
            </select>
          </Field>
          <Field label="Correo de campaña">
            <OptionSelect label="Campaña" value={t.campaignId ?? ""} onChange={(v) => onChange({ ...t, campaignId: v || null })} options={refs.campaigns} empty="Cualquier campaña" />
          </Field>
        </>
      ) : null}
      <p className="text-[12px] leading-relaxed text-slate-500">Cuando esto pasa con un interesado, entra al flujo y recorre los pasos conectados.</p>
    </div>
  );
}

const hint = <p className="text-[11.5px] text-slate-400">Usa {"{{nombre}}"} para el nombre del interesado.</p>;

export function StepFields({ step: s, refs, emailEnabled, onChange }: { step: FlowStep; refs: Refs; emailEnabled: boolean; onChange: (s: FlowStep) => void }) {
  switch (s.type) {
    case "wait":
      return (
        <Field label="Esperar">
          <div className="flex gap-2">
            <input className={cn(crmField, "h-9 w-24")} type="number" min={1} max={365} value={s.amount} onChange={(e) => onChange({ ...s, amount: Math.max(1, Math.min(365, Number(e.target.value) || 1)) })} />
            <select className={cn(crmField, "h-9 flex-1")} value={s.unit} onChange={(e) => onChange({ ...s, unit: e.target.value as "hours" | "days" })}>
              <option value="hours">horas</option>
              <option value="days">días</option>
            </select>
          </div>
        </Field>
      );
    case "task":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Título">
            <input className={crmInput} maxLength={160} value={s.title} onChange={(e) => onChange({ ...s, title: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Tipo">
              <select className={crmInput} value={s.taskType} onChange={(e) => onChange({ ...s, taskType: e.target.value as typeof s.taskType })}>
                {Object.entries(TASK_TYPE_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Vence">
              <select className={crmInput} value={s.dueInDays} onChange={(e) => onChange({ ...s, dueInDays: Number(e.target.value) })}>
                {[0, 1, 2, 3, 7].map((n) => (
                  <option key={n} value={n}>
                    {n === 0 ? "Hoy" : n === 1 ? "Mañana" : `En ${n} días`}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Asignar a">
            <OptionSelect label="Asignar a" value={s.assignTo ?? ""} onChange={(v) => onChange({ ...s, assignTo: v || null })} options={refs.members} empty="Sin asignar (la ve el equipo)" />
          </Field>
          {hint}
        </div>
      );
    case "move":
      return (
        <Field label="Etapa">
          <OptionSelect label="Etapa" value={s.columnId} onChange={(v) => onChange({ ...s, columnId: v })} options={refs.columns} empty="Elige la etapa…" />
        </Field>
      );
    case "tag":
    case "untag":
      return (
        <Field label="Etiqueta">
          <input className={crmInput} maxLength={40} value={s.tag} placeholder="Ej.: Reactivar" onChange={(e) => onChange({ ...s, tag: e.target.value })} />
        </Field>
      );
    case "assign":
      return (
        <Field label="Responsable">
          <OptionSelect label="Responsable" value={s.userId} onChange={(v) => onChange({ ...s, userId: v })} options={refs.members} empty="Elige a quién…" />
        </Field>
      );
    case "priority":
      return (
        <Field label="Prioridad">
          <select className={crmInput} value={s.priority} onChange={(e) => onChange({ ...s, priority: e.target.value as typeof s.priority })}>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABEL[p]}
              </option>
            ))}
          </select>
        </Field>
      );
    case "note":
      return (
        <div className="flex flex-col gap-2">
          <Field label="Nota (la ve el equipo en la ficha del interesado)">
            <textarea className={cn(crmArea, "min-h-[90px]")} maxLength={1000} value={s.text} onChange={(e) => onChange({ ...s, text: e.target.value })} />
          </Field>
          {hint}
        </div>
      );
    case "notify":
      return (
        <div className="flex flex-col gap-2">
          <Field label="Aviso (llega a la campana del equipo)">
            <textarea className={cn(crmArea, "min-h-[70px]")} maxLength={300} value={s.message} onChange={(e) => onChange({ ...s, message: e.target.value })} />
          </Field>
          {hint}
        </div>
      );
    case "email":
      return (
        <div className="flex flex-col gap-3">
          {!emailEnabled ? (
            <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[12.5px] text-amber-800">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Los envíos de correo están desactivados en Configuración: este paso se saltará.
            </p>
          ) : null}
          <Field label="Asunto">
            <input className={crmInput} maxLength={140} value={s.subject} onChange={(e) => onChange({ ...s, subject: e.target.value })} />
          </Field>
          <Field label="Contenido">
            <OptionSelect label="Diseño" value={s.design ?? ""} onChange={(v) => onChange({ ...s, design: v || undefined })} options={refs.designs} empty="Texto simple (escribirlo aquí)" />
          </Field>
          {s.design ? (
            <p className="text-[12px] text-slate-500">Se envía el diseño elegido. Edítalo en Campañas › Plantillas.</p>
          ) : (
            <Field label="Mensaje">
              <textarea className={cn(crmArea, "min-h-[160px]")} maxLength={4000} value={s.body} onChange={(e) => onChange({ ...s, body: e.target.value })} />
            </Field>
          )}
          <p className="text-[11.5px] leading-relaxed text-slate-400">Solo va a quien aceptó recibir comunicaciones y lleva enlace de baja. Usa {"{{nombre}}"}; no incluyas datos de salud.</p>
        </div>
      );
    case "enroll_flow":
      return (
        <div className="flex flex-col gap-2">
          <Field label="Flujo">
            <OptionSelect label="Flujo" value={s.flowId} onChange={(v) => onChange({ ...s, flowId: v })} options={refs.flows} empty="Elige el flujo…" />
          </Field>
          <p className="text-[12px] text-slate-500">Si ese flujo no está activo, se salta. Este flujo sigue con el próximo paso.</p>
        </div>
      );
    case "exit_flow":
      return (
        <Field label="Sacar de">
          <OptionSelect label="Flujo" value={s.flowId ?? ""} onChange={(v) => onChange({ ...s, flowId: v || null })} options={refs.flows} empty="Todos los demás flujos" />
        </Field>
      );
    case "webhook":
      return (
        <div className="flex flex-col gap-2">
          <Field label="Dirección (https)">
            <input className={crmInput} maxLength={500} value={s.url} onChange={(e) => onChange({ ...s, url: e.target.value })} />
          </Field>
          <p className="text-[12px] leading-relaxed text-slate-500">Envía un POST con nombre, correo, canal y etiquetas del interesado (nunca datos clínicos). Sirve para conectar con otras herramientas como Zapier o Make.</p>
        </div>
      );
  }
}

export function WaitUntilFields({ cond, days, refs, onChange }: { cond: FlowCondition; days: number; refs: Refs; onChange: (cond: FlowCondition, days: number) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <ConditionFields cond={cond} refs={refs} onChange={(c) => onChange(c, days)} hideHint />
      <Field label="Esperar como máximo (días)">
        <input className={crmInput} type="number" min={1} max={60} value={days} onChange={(e) => onChange(cond, Math.max(1, Math.min(60, Number(e.target.value) || 1)))} />
      </Field>
      <p className="text-[12px] leading-relaxed text-slate-500">Sigue por <b className="text-success">Sí</b> apenas se cumple (por ejemplo, cuando responde); si pasa el plazo, sigue por <b className="text-slate-700">No</b>.</p>
    </div>
  );
}

export function StickyFields({ text, color, onChange }: { text: string; color: "amber" | "sky" | "rose" | "slate"; onChange: (text: string, color: "amber" | "sky" | "rose" | "slate") => void }) {
  return (
    <div className="flex flex-col gap-3">
      <Field label="Nota">
        <textarea className={cn(crmArea, "min-h-[110px]")} maxLength={500} value={text} onChange={(e) => onChange(e.target.value, color)} placeholder="Ej.: este camino es para pacientes de kinesiología" />
      </Field>
      <Field label="Color">
        <div className="flex gap-2">
          {(["amber", "sky", "rose", "slate"] as const).map((c) => (
            <button key={c} type="button" aria-label={c} aria-pressed={color === c} onClick={() => onChange(text, c)} className={cn("h-7 w-7 rounded-full border-2", STICKY_BG[c], color === c ? "border-slate-700" : "border-transparent")} />
          ))}
        </div>
      </Field>
      <p className="text-[12px] text-slate-500">Las notas solo explican el flujo: no se ejecutan ni se conectan.</p>
    </div>
  );
}

export const STICKY_BG = { amber: "bg-amber-100", sky: "bg-sky-100", rose: "bg-rose-100", slate: "bg-slate-200" } as const;

export function ConditionFields({ cond: c, refs, onChange, hideHint }: { cond: FlowCondition; refs: Refs; onChange: (c: FlowCondition) => void; hideHint?: boolean }) {
  const needs = CONDITION_NEEDS_VALUE[c.field];
  return (
    <div className="flex flex-col gap-3">
      <Field label="Si el interesado…">
        <select className={crmInput} value={c.field} onChange={(e) => onChange({ field: e.target.value as FlowCondition["field"], op: c.op, value: "" })}>
          {CONDITION_FIELDS.map((f) => (
            <option key={f} value={f}>
              {CONDITION_LABEL[f]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Se cumple cuando">
        <select className={crmInput} value={c.op} onChange={(e) => onChange({ ...c, op: e.target.value as "is" | "is_not" })}>
          <option value="is">Sí</option>
          <option value="is_not">No</option>
        </select>
      </Field>
      {needs ? (
        <Field label="Valor">
          {c.field === "tag" ? (
            <input className={crmInput} maxLength={60} value={c.value} placeholder="Etiqueta" onChange={(e) => onChange({ ...c, value: e.target.value })} />
          ) : c.field === "channel" ? (
            <OptionSelect label="Canal" value={c.value} onChange={(v) => onChange({ ...c, value: v })} options={CHANNELS} empty="Elige el canal…" />
          ) : c.field === "stage" ? (
            <OptionSelect label="Etapa" value={c.value} onChange={(v) => onChange({ ...c, value: v })} options={refs.columns} empty="Elige la etapa…" />
          ) : (
            <OptionSelect label="Prioridad" value={c.value} onChange={(v) => onChange({ ...c, value: v })} options={PRIORITIES.map((p) => ({ id: p, label: PRIORITY_LABEL[p] }))} empty="Elige la prioridad…" />
          )}
        </Field>
      ) : null}
      {hideHint ? null : <p className="text-[12px] leading-relaxed text-slate-500">Si se cumple, sigue por <b className="text-success">Sí</b>; si no, por <b className="text-slate-700">No</b>. Una salida sin conectar termina el flujo.</p>}
    </div>
  );
}

export function SplitFields({ percentA, onChange }: { percentA: number; onChange: (v: number) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <Field label={`Rama A: ${percentA}% · Rama B: ${100 - percentA}%`}>
        <input type="range" min={1} max={99} value={percentA} onChange={(e) => onChange(Number(e.target.value))} className="accent-[rgb(var(--rd-accent-strong))]" />
      </Field>
      <p className="text-[12px] leading-relaxed text-slate-500">Reparte a los interesados al azar para comparar dos caminos (por ejemplo, dos correos distintos).</p>
    </div>
  );
}
