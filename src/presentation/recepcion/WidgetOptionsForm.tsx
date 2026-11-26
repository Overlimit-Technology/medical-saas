"use client";

import { Field, Input, Select } from "@/presentation/ui";
import { optionsOf, type PanelWidget } from "@/lib/reception/widgets";

type Doctor = { id: string; name: string };

function Check({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm text-slate-900">
      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-accent-strong" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint ? <span className="mt-0.5 block text-[12.5px] text-slate-500">{hint}</span> : null}
      </span>
    </label>
  );
}

/** Opciones propias de cada widget. Cada cambio se aplica al tiro y se guarda con el panel. */
export default function WidgetOptionsForm({ widget, doctors, onChange }: { widget: PanelWidget; doctors: Doctor[]; onChange: (options: Record<string, unknown>) => void }) {
  const set = (patch: Record<string, unknown>) => onChange({ ...widget.options, ...patch });
  if (widget.key === "agenda") {
    const o = optionsOf("agenda", widget.options);
    const toggle = (id: string) => set({ doctorIds: o.doctorIds.includes(id) ? o.doctorIds.filter((x) => x !== id) : [...o.doctorIds, id] });
    return (
      <div className="flex flex-col gap-5">
        <Field label="Cómo se ve">
          <Select value={o.view} onChange={(v) => set({ view: v })} ariaLabel="Cómo se ve" options={[{ value: "columns", label: "Una columna por profesional" }, { value: "tabs", label: "Pestañas por profesional" }]} />
        </Field>
        <fieldset className="flex flex-col gap-2.5">
          <legend className="mb-1 text-sm font-medium text-slate-900">Profesionales a mostrar</legend>
          <Check label="Todos" checked={o.doctorIds.length === 0} onChange={() => set({ doctorIds: [] })} />
          {doctors.map((d) => <Check key={d.id} label={d.name} checked={o.doctorIds.includes(d.id)} onChange={() => toggle(d.id)} />)}
          {!doctors.length ? <p className="text-[13px] text-slate-500">Hoy no hay profesionales con citas.</p> : null}
        </fieldset>
        <Check label="Ocultar citas canceladas" checked={o.hideCancelled} onChange={(v) => set({ hideCancelled: v })} />
      </div>
    );
  }
  if (widget.key === "waiting") {
    const o = optionsOf("waiting", widget.options);
    return (
      <div className="flex flex-col gap-5">
        <Field label="Avisar cuando alguien espera más de" hint="En minutos. La tarjeta se pone ámbar al acercarse y roja al pasarse.">
          <Input type="number" min={1} max={240} inputMode="numeric" value={String(o.thresholdMinutes)} onChange={(e) => set({ thresholdMinutes: Math.min(240, Math.max(1, Number(e.target.value) || 1)) })} />
        </Field>
        <Field label="Cómo se ve">
          <Select value={o.view} onChange={(v) => set({ view: v })} ariaLabel="Cómo se ve" options={[{ value: "list", label: "Lista" }, { value: "cards", label: "Tarjetas" }]} />
        </Field>
        <Field label="Orden">
          <Select value={o.sort} onChange={(v) => set({ sort: v })} ariaLabel="Orden" options={[{ value: "arrival", label: "Por hora de llegada" }, { value: "appointment", label: "Por hora de la cita" }]} />
        </Field>
        <Field label="Profesional">
          <Select value={o.doctorId ?? ""} onChange={(v) => set({ doctorId: v || null })} ariaLabel="Profesional" options={[{ value: "", label: "Todos" }, ...doctors.map((d) => ({ value: d.id, label: d.name }))]} />
        </Field>
        <Check label="Sonido al llegar o llamar a un paciente" hint="Suena solo en este panel mientras esté abierto." checked={o.sound} onChange={(v) => set({ sound: v })} />
      </div>
    );
  }
  if (widget.key === "tasks") {
    const o = optionsOf("tasks", widget.options);
    return (
      <div className="flex flex-col gap-5">
        <Field label="Filtro al abrir">
          <Select value={o.filter} onChange={(v) => set({ filter: v })} ariaLabel="Filtro al abrir" options={[{ value: "today", label: "Hoy" }, { value: "overdue", label: "Atrasadas" }, { value: "done", label: "Completadas" }]} />
        </Field>
        <Field label="De quién">
          <Select value={o.scope} onChange={(v) => set({ scope: v })} ariaLabel="De quién" options={[{ value: "mine", label: "Mis tareas" }, { value: "team", label: "Las del equipo" }]} />
        </Field>
      </div>
    );
  }
  if (widget.key === "cash") {
    const o = optionsOf("cash", widget.options);
    return (
      <Field label="Movimientos a mostrar">
        <Select value={String(o.movements)} onChange={(v) => set({ movements: Number(v) })} ariaLabel="Movimientos a mostrar" options={[3, 5, 8, 10].map((n) => ({ value: String(n), label: `Los últimos ${n}` }))} />
      </Field>
    );
  }
  if (widget.key === "chats") {
    const o = optionsOf("chats", widget.options);
    return <Check label="Mostrar solo conversaciones con mensajes sin leer" checked={o.unreadOnly} onChange={(v) => set({ unreadOnly: v })} />;
  }
  return <p className="text-sm text-slate-500">Este widget no tiene opciones.</p>;
}
