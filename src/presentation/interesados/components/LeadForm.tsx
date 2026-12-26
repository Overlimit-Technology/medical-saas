"use client";

/**
 * Agregar o editar a un interesado. A la vista queda lo que se sabe al contestar el teléfono (quién es, cómo
 * ubicarlo, por dónde llegó y cuándo volver a hablarle); el resto va en «Más datos».
 */
import { useId, useRef, useState } from "react";
import { X } from "lucide-react";
import type { DoctorOption, Lead, LeadChannel, LeadPriority } from "@/domain/leads/entities/Lead";
import { CHANNEL_LABELS, PRIORITY_LABELS } from "@/domain/leads/entities/Lead";
import type { PipelineColumn } from "@/domain/leads/entities/Pipeline";
import { Button, DateField, Field, Input, Select, SidePanel, Textarea } from "@/presentation/ui";
import type { LeadFormData, SaveResult } from "../LeadsViewModel";

type Props = {
  lead: Lead | null;
  columns: PipelineColumn[];
  tags: string[];
  doctors: DoctorOption[];
  /** Si no se pudo guardar, el panel sigue abierto con lo escrito. */
  onSave: (data: LeadFormData) => Promise<SaveResult>;
  onClose: () => void;
  /** Etapa con la que parte un interesado nuevo (el "+" de una columna del tablero). */
  defaultColumnId?: string | null;
};

const channelOptions = (Object.entries(CHANNEL_LABELS) as [LeadChannel, string][]).map(([value, label]) => ({ value, label }));
const priorityOptions = (Object.entries(PRIORITY_LABELS) as [LeadPriority, string][]).map(([value, label]) => ({ value, label }));

export default function LeadForm({ lead, columns, tags, doctors, onSave, onClose, defaultColumnId }: Props) {
  const formId = useId();
  const [form, setForm] = useState<LeadFormData>({
    name: lead?.name ?? "",
    company: lead?.company ?? "",
    channel: lead?.channel ?? "whatsapp",
    phone: lead?.phone ?? "",
    email: lead?.email ?? "",
    sector: lead?.sector ?? "",
    columnId: lead?.columnId ?? defaultColumnId ?? columns[0]?.id ?? "",
    priority: lead?.priority ?? "medium",
    estimatedBudget: lead?.estimatedBudget ? String(lead.estimatedBudget) : "",
    mainNote: lead?.mainNote ?? "",
    tags: lead?.tags ? [...lead.tags] : [],
    assignedDoctorId: lead?.assignedDoctorId ?? "",
    followUpDate: lead?.followUpDate ? lead.followUpDate.slice(0, 10) : "",
  });
  const [tagInput, setTagInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const noName = tried && !form.name.trim();

  const set = <K extends keyof LeadFormData>(key: K, value: LeadFormData[K]) => setForm((prev) => ({ ...prev, [key]: value }));
  const addTag = () => {
    const t = tagInput.trim().toLowerCase();
    if (t && !form.tags.includes(t)) set("tags", [...form.tags, t]);
    setTagInput("");
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!form.name.trim()) return nameRef.current?.focus();
    // Una etiqueta escrita sin apretar «Agregar» también cuenta.
    const pending = tagInput.trim().toLowerCase();
    setSaving(true);
    setFailed(null);
    const res = await onSave(pending && !form.tags.includes(pending) ? { ...form, tags: [...form.tags, pending] } : form);
    if (!res.ok) {
      setFailed(res.error ?? "Revisa tu conexión e intenta otra vez.");
      setSaving(false);
    }
  }

  return (
    <SidePanel
      open
      onClose={onClose}
      width={520}
      title={lead ? "Editar interesado" : "Nuevo interesado"}
      description={lead ? undefined : "Alguien que preguntó y todavía no es paciente."}
      notice={failed ? <p role="alert" className="text-sm text-danger">No se guardó. {failed} Lo que escribiste sigue aquí.</p> : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form={formId} loading={saving}>{lead ? "Guardar cambios" : "Agregar interesado"}</Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5">
        <Field label="Nombre" required error={noName ? "Escribe al menos su nombre." : null}>
          <Input ref={nameRef} autoFocus autoComplete="off" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Nombre y apellido" maxLength={120} />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Teléfono">
            <Input type="tel" autoComplete="off" value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+56 9 1234 5678" />
          </Field>
          <Field label="Correo">
            <Input type="email" autoComplete="off" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="nombre@correo.cl" />
          </Field>
          <Field label="¿Por dónde llegó?">
            <Select ariaLabel="¿Por dónde llegó?" value={form.channel} onChange={(v) => set("channel", v as LeadChannel)} options={channelOptions} />
          </Field>
          <Field label="¿En qué etapa va?">
            <Select ariaLabel="¿En qué etapa va?" value={form.columnId} onChange={(v) => set("columnId", v)} options={columns.map((c) => ({ value: c.id, label: c.name }))} />
          </Field>
          <Field label="¿Cuándo volver a hablarle?">
            <DateField value={form.followUpDate} onChange={(v) => set("followUpDate", v)} placeholder="Elegir día" />
          </Field>
          <Field label="¿Quién le atendería?">
            <Select ariaLabel="¿Quién le atendería?" value={form.assignedDoctorId} onChange={(v) => set("assignedDoctorId", v)} options={[{ value: "", label: "Por definir" }, ...doctors.map((d) => ({ value: d.id, label: d.specialty ? `${d.name} · ${d.specialty}` : d.name }))]} />
          </Field>
        </div>
        <Field label="¿Qué necesita?" hint="Sin datos de salud delicados: esto lo ve todo el equipo de ventas.">
          <Textarea rows={3} value={form.mainNote} onChange={(e) => set("mainNote", e.target.value)} placeholder="Preguntó por el precio de una limpieza dental" />
        </Field>

        <details className="group rounded-2xl border border-line px-4 py-3" open={Boolean(lead && (lead.company || lead.sector || lead.estimatedBudget || lead.tags.length)) || undefined}>
          <summary className="cursor-pointer text-[15px] font-semibold text-accent-strong">Más datos</summary>
          <div className="mt-4 grid gap-5 pb-2 sm:grid-cols-2">
            <Field label="Presupuesto aproximado">
              <Input inputMode="numeric" value={form.estimatedBudget ? Number(form.estimatedBudget).toLocaleString("es-CL") : ""} onChange={(e) => set("estimatedBudget", e.target.value.replace(/\D/g, "").slice(0, 10))} placeholder="$0" />
            </Field>
            <Field label="Prioridad">
              <Select ariaLabel="Prioridad" value={form.priority} onChange={(v) => set("priority", v as LeadPriority)} options={priorityOptions} />
            </Field>
            <Field label="Empresa o convenio">
              <Input value={form.company} onChange={(e) => set("company", e.target.value)} />
            </Field>
            <Field label="Área que le interesa">
              <Input value={form.sector} onChange={(e) => set("sector", e.target.value)} placeholder="Dermatología" />
            </Field>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Field label="Etiquetas" hint="Sirven para encontrar después a personas parecidas.">
                <Input
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    addTag();
                  }}
                  list={`${formId}-etiquetas`}
                  maxLength={40}
                  placeholder="implantes"
                  trailing={tagInput.trim() ? <button type="button" onClick={addTag} className="rounded-lg px-2.5 py-1.5 text-sm font-semibold text-accent-strong hover:bg-accent-soft">Agregar</button> : undefined}
                  className={tagInput.trim() ? "pr-24" : undefined}
                />
              </Field>
              <datalist id={`${formId}-etiquetas`}>
                {tags.filter((t) => !form.tags.includes(t)).map((t) => <option key={t} value={t} />)}
              </datalist>
              {form.tags.length ? (
                <ul className="flex flex-wrap gap-1.5">
                  {form.tags.map((tag) => (
                    <li key={tag} className="inline-flex items-center gap-1 rounded-full bg-accent-soft py-1 pl-3 pr-1 text-sm font-medium text-accent-strong">
                      {tag}
                      <button type="button" onClick={() => set("tags", form.tags.filter((t) => t !== tag))} aria-label={`Quitar la etiqueta ${tag}`} className="grid h-6 w-6 place-items-center rounded-full hover:bg-white">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </div>
        </details>
      </form>
    </SidePanel>
  );
}
