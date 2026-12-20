"use client";

/**
 * Detalle de un formulario de captación, al costado (D-173).
 * - Diseño: título, texto, campos (nombre y teléfono siempre van), etapa de entrada y mensaje final.
 * - Compartir: enlace, QR, botón para el sitio de la clínica (D-175) y código para insertarlo.
 */
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Copy, ExternalLink, Plus, Trash2 } from "lucide-react";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { SidePanel } from "@/presentation/ui";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import { conversionRate } from "@/lib/crm/formViews";
import type { FormDto } from "@/server/crm/CaptureService";
import { crmArea, crmField, crmInput, Field, PanelTabs, Section, Switch } from "../ui";
import Qr from "./Qr";

type FieldDraft = FormDto["fields"][number];
type Option = { id: string; label: string };
type Tab = "design" | "share";

const EXTRA: Array<{ type: FieldDraft["type"]; label: string; defaultLabel: string }> = [
  { type: "email", label: "Correo", defaultLabel: "Correo" },
  { type: "textarea", label: "Mensaje", defaultLabel: "¿En qué te podemos ayudar?" },
  { type: "select", label: "Opciones", defaultLabel: "Motivo de consulta" },
  { type: "text", label: "Texto", defaultLabel: "Comuna" },
];
const TYPE_LABEL: Record<FieldDraft["type"], string> = { text: "Texto", phone: "Teléfono", email: "Correo", textarea: "Mensaje", select: "Opciones" };

const blank = () => ({
  name: "",
  title: "Déjanos tus datos y te contactamos",
  intro: "",
  fields: [
    { key: "nombre", label: "Nombre", type: "text", required: true },
    { key: "telefono", label: "Teléfono", type: "phone", required: true },
    { key: "correo", label: "Correo", type: "email", required: false },
    { key: "mensaje", label: "¿En qué te podemos ayudar?", type: "textarea", required: false },
  ] as FieldDraft[],
  submitLabel: "Enviar",
  thanks: "",
  columnId: "" as string,
  tags: "",
  active: true,
});

export const formUrl = (slug: string, ref?: string) => `${typeof window === "undefined" ? "" : window.location.origin}/f/${slug}${ref ? `?ref=${ref}` : ""}`;

export default function FormPanel({ open, form, pending, columns, canManage, onClose, onCreated }: {
  open: boolean;
  pending?: boolean;
  form: FormDto | null;
  columns: Option[];
  canManage: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [tab, setTab] = useState<Tab>(form ? "share" : "design");
  useEffect(() => setTab(form ? "share" : "design"), [form?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const conversion = form ? conversionRate(form.submissions, form.views) : null;
  return (
    <SidePanel
      open={open}
      onClose={onClose}
      width={640}
      title={form ? form.name : "Nuevo formulario"}
      description={form ? `${form.active ? "Activo" : "Pausado"} · ${form.views} vistas únicas · ${form.submissions} envíos${conversion != null ? ` (${conversion}%)` : ""}` : "Cada envío entra a Interesados con su consentimiento."}
    >
      {form ? (
        <PanelTabs
          label="Secciones del formulario"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "share", label: "Compartir" },
            ...(canManage ? [{ id: "design" as const, label: "Diseño" }] : []),
          ]}
        />
      ) : null}
      <div key={`${form?.id ?? "nuevo"}-${tab}`} className="zs-in">
        {pending ? <p className="flex items-center gap-2 py-10 text-[13px] text-slate-500"><span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-200 border-t-accent" /> Abriendo…</p> : null}
        {form && tab === "share" ? <Share form={form} /> : null}
        {!pending && (!form || tab === "design") && canManage ? <Design form={form} columns={columns} onSaved={(id) => (form ? setTab("share") : onCreated(id))} onDeleted={onClose} /> : null}
      </div>
    </SidePanel>
  );
}

function CopyRow({ label, value, mono = true }: { label: string; value: string; mono?: boolean }) {
  const toast = useToast();
  return (
    <div className="flex items-center gap-1.5">
      <input readOnly value={value} aria-label={label} className={cn(crmInput, mono && "font-mono text-[12px]")} onFocus={(e) => e.currentTarget.select()} />
      <button
        type="button"
        className={btnClass("quiet", "sm", "!h-9 shrink-0")}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            toast({ tone: "success", message: `${label} copiado.` });
          } catch {
            toast({ tone: "error", message: "No se pudo copiar. Selecciona el texto y cópialo." });
          }
        }}
      >
        <Copy className="h-4 w-4" strokeWidth={1.9} /> Copiar
      </button>
    </div>
  );
}

function Share({ form }: { form: FormDto }) {
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  if (!origin) return null;
  const url = `${origin}/f/${form.slug}`;
  const script = `<script src="${origin}/api/public/widget/${form.slug}" async></script>`;
  const iframe = `<iframe src="${url}?embed=1&ref=sitio" title="${form.title.replace(/"/g, "'")}" style="width:100%;max-width:520px;height:640px;border:0"></iframe>`;
  return (
    <>
      {!form.active ? <p className="mb-4 rounded-xl bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-800">Este formulario está pausado: el enlace muestra que ya no está disponible.</p> : null}
      <Section
        title="Enlace"
        aside={
          <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-accent-strong hover:underline">
            Abrir <ExternalLink className="h-3.5 w-3.5" />
          </a>
        }
      >
        <CopyRow label="Enlace" value={url} />
        <p className="mt-2 text-[12px] text-slate-500">Para medir de dónde llegan, agrega <span className="font-mono">?ref=instagram</span> (o el canal) al final.</p>
      </Section>
      <Section title="Código QR">
        <Qr value={`${url}?ref=qr`} fileName={`formulario-${form.slug}`} />
      </Section>
      <Section title="Botón para tu sitio web">
        <p className="mb-2 text-[13px] text-slate-600">Pega esta línea antes de &lt;/body&gt; en tu sitio: aparece un botón «Escríbenos» que abre el formulario.</p>
        <CopyRow label="Código del botón" value={script} />
        <p className="mt-2 text-[12px] text-slate-500">
          Cambia el texto o el color agregando <span className="font-mono">?texto=Agenda%20aquí&amp;color=%230f8f9c</span> a la dirección del script.
        </p>
      </Section>
      <Section title="Insertar en una página">
        <CopyRow label="Código para insertar" value={iframe} />
      </Section>
    </>
  );
}

function Design({ form, columns, onSaved, onDeleted }: { form: FormDto | null; columns: Option[]; onSaved: (id: string) => void; onDeleted: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [d, setD] = useState(() =>
    form
      ? { name: form.name, title: form.title, intro: form.intro, fields: form.fields, submitLabel: form.submitLabel, thanks: form.thanks, columnId: form.columnId ?? "", tags: form.tags.join(", "), active: form.active }
      : blank(),
  );
  const [optionDrafts, setOptionDrafts] = useState<Record<string, string>>(() => Object.fromEntries(d.fields.filter((f) => f.options).map((f) => [f.key, f.options!.join(", ")])));
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((cur) => ({ ...cur, [k]: v }));
  const setField = (i: number, patch: Partial<FieldDraft>) => setD((cur) => ({ ...cur, fields: cur.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) }));
  const move = (i: number, dir: -1 | 1) =>
    setD((cur) => {
      const fields = [...cur.fields];
      const j = i + dir;
      if (j < 2 || j >= fields.length) return cur;
      [fields[i], fields[j]] = [fields[j], fields[i]];
      return { ...cur, fields };
    });

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy("save");
    try {
      const fields = d.fields.map((f) =>
        f.type === "select" ? { ...f, options: (optionDrafts[f.key] ?? "").split(",").map((o) => o.trim()).filter(Boolean) } : { key: f.key, label: f.label, type: f.type, required: f.required },
      );
      const body = { ...d, fields, columnId: d.columnId || null, tags: d.tags.split(",").map((t) => t.trim()).filter(Boolean) };
      const res = await fetch(form ? `/api/crm/forms/${form.id}` : "/api/crm/forms", { method: form ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; item?: { id: string } } | null;
      if (!res.ok || !data?.ok) throw new Error(data?.error || "No se pudo guardar.");
      toast({ tone: "success", message: form ? "Formulario guardado." : "Formulario creado. Ya puedes compartirlo." });
      router.refresh();
      onSaved(data.item?.id ?? form?.id ?? "");
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo guardar." });
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!form || !(await confirm({ title: `¿Eliminar «${form.name}»?`, message: "El enlace dejará de funcionar. Los interesados que ya llegaron se mantienen.", confirmLabel: "Eliminar", tone: "danger" }))) return;
    setBusy("delete");
    try {
      const res = await fetch(`/api/crm/forms/${form.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      toast({ tone: "success", message: "Formulario eliminado." });
      onDeleted();
      router.refresh();
    } catch {
      toast({ tone: "error", message: "No se pudo eliminar." });
    } finally {
      setBusy(null);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-6">
      <Section title="Lo que ve la persona">
        <div className="grid gap-3">
          <Field label="Nombre interno" hint="Solo lo ve el equipo. Ej.: Formulario Instagram">
            <input className={crmInput} required maxLength={80} value={d.name} onChange={(e) => set("name", e.target.value)} />
          </Field>
          <Field label="Título">
            <input className={crmInput} required maxLength={120} value={d.title} onChange={(e) => set("title", e.target.value)} />
          </Field>
          <Field label="Texto (opcional)">
            <textarea className={cn(crmArea, "min-h-[64px]")} maxLength={500} value={d.intro} onChange={(e) => set("intro", e.target.value)} />
          </Field>
        </div>
      </Section>

      <Section title="Campos">
        <ul className="flex flex-col gap-2">
          {d.fields.map((f, i) => {
            const fixed = i < 2;
            return (
              <li key={f.key} className="zs-row-in rounded-[14px] border border-slate-200/80 bg-slate-50/60 p-3" style={{ ["--k" as string]: i }}>
                <div className="flex items-center gap-2">
                  <span className="w-[68px] shrink-0 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">{TYPE_LABEL[f.type]}</span>
                  <input className={cn(crmField, "h-9 min-w-0 flex-1")} value={f.label} maxLength={60} disabled={fixed} aria-label="Nombre del campo" onChange={(e) => setField(i, { label: e.target.value })} />
                  {fixed ? (
                    <span className="w-[132px] shrink-0 text-right text-[12px] text-slate-400">Siempre</span>
                  ) : (
                    <span className="flex w-[132px] shrink-0 items-center justify-end gap-1">
                      <span className="mr-1 flex items-center gap-1.5 text-[12px] text-slate-500">
                        <Switch checked={f.required} onChange={(v) => setField(i, { required: v })} label={`«${f.label}» obligatorio`} /> Oblig.
                      </span>
                      <button type="button" aria-label="Subir" disabled={i === 2} onClick={() => move(i, -1)} className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 hover:bg-white hover:text-slate-800 disabled:opacity-30">
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" aria-label="Bajar" disabled={i === d.fields.length - 1} onClick={() => move(i, 1)} className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 hover:bg-white hover:text-slate-800 disabled:opacity-30">
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" aria-label="Quitar campo" onClick={() => setD((cur) => ({ ...cur, fields: cur.fields.filter((_, j) => j !== i) }))} className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 hover:bg-white hover:text-red-600">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  )}
                </div>
                {f.type === "select" ? (
                  <input
                    className={cn(crmInput, "mt-2")}
                    placeholder="Opciones separadas por coma: Kinesiología, Nutrición, Otro"
                    aria-label={`Opciones de ${f.label}`}
                    value={optionDrafts[f.key] ?? ""}
                    onChange={(e) => setOptionDrafts((cur) => ({ ...cur, [f.key]: e.target.value }))}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
        {d.fields.length < 12 ? (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {EXTRA.map((x) => (
              <button
                key={x.type}
                type="button"
                className={btnClass("ghost", "sm", "!h-8")}
                onClick={() => setD((cur) => ({ ...cur, fields: [...cur.fields, { key: `${x.type}_${Math.random().toString(36).slice(2, 7)}`, label: x.defaultLabel, type: x.type, required: false }] }))}
              >
                <Plus className="h-3.5 w-3.5" /> {x.label}
              </button>
            ))}
          </div>
        ) : null}
        <p className="mt-2 text-[12px] text-slate-500">No pidas datos de salud: el formulario es para contactar, no para la ficha clínica.</p>
      </Section>

      <Section title="Al enviar">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Entra a la etapa">
            <select className={crmInput} value={d.columnId} onChange={(e) => set("columnId", e.target.value)}>
              <option value="">Primera etapa del embudo principal</option>
              {columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Etiquetas" hint="Separadas por coma">
            <input className={crmInput} value={d.tags} maxLength={200} onChange={(e) => set("tags", e.target.value)} placeholder="Instagram, Verano" />
          </Field>
          <Field label="Texto del botón">
            <input className={crmInput} required maxLength={40} value={d.submitLabel} onChange={(e) => set("submitLabel", e.target.value)} />
          </Field>
          <Field label="Mensaje final (opcional)">
            <input className={crmInput} maxLength={300} value={d.thanks} onChange={(e) => set("thanks", e.target.value)} placeholder="Te contactamos hoy mismo." />
          </Field>
        </div>
        <label className="mt-3 flex items-center gap-2.5 text-[13px] text-slate-700">
          <Switch checked={d.active} onChange={(v) => set("active", v)} label="Formulario activo" /> Recibir envíos
        </label>
      </Section>

      <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-4">
        <button className={btnClass("primary", "sm", "!h-9")} disabled={!!busy}>
          {busy === "save" ? "Guardando…" : form ? "Guardar cambios" : "Crear formulario"}
        </button>
        {form ? (
          <button type="button" className={btnClass("danger", "sm", "!h-9")} onClick={remove} disabled={!!busy}>
            <Trash2 className="h-4 w-4" strokeWidth={1.9} /> Eliminar
          </button>
        ) : null}
      </div>
    </form>
  );
}
