"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { FieldDef } from "@/presentation/crm/contactos/extras";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { Button, Field, Input } from "@/presentation/ui";
import { Choice, ItemList, ItemRow, SettingCard, SettingPage, SettingWait, useSetting } from "../kit";

const TYPES: Array<{ value: FieldDef["type"]; label: string }> = [{ value: "text", label: "Texto" }, { value: "select", label: "Elegir de una lista" }, { value: "number", label: "Número" }, { value: "date", label: "Fecha" }];
const typeLabel = (d: FieldDef) => (d.type === "select" ? d.options.join(", ") : TYPES.find((t) => t.value === d.type)?.label ?? "Texto");
const IDEAS: FieldDef[] = [
  { key: "", label: "Previsión", type: "select", options: ["Fonasa", "Isapre", "Particular"] },
  { key: "", label: "Comuna", type: "text", options: [] },
  { key: "", label: "Cómo prefiere que le hablen", type: "select", options: ["WhatsApp", "Llamada", "Correo"] },
];

/** Ventas › Datos propios y etiquetas. */
export default function ContactDataSettings() {
  const confirm = useConfirm();
  const toast = useToast();
  const fields = useSetting("/api/crm/contacts/fields", (j) => ({ items: (j.items as FieldDef[]) ?? [] }), { method: "PUT", reply: true });
  const [open, setOpen] = useState<number | "new" | null>(null);
  const [draft, setDraft] = useState<FieldDef | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const items = fields.value?.items;

  useEffect(() => {
    fetch("/api/leads/pipeline", { cache: "no-store" }).then((r) => r.json()).then((j: { ok?: boolean; tags?: string[] }) => setTags(j.ok ? j.tags ?? [] : [])).catch(() => {});
  }, []);

  if (!items) return <SettingPage id="contact-fields"><SettingWait error={fields.error} onRetry={fields.load} shape="list" /></SettingPage>;

  function show(at: number | "new" | null, start?: FieldDef) {
    setOpen(at);
    setDraft(at === null ? null : (start ?? (at === "new" ? { key: "", label: "", type: "text", options: [] } : { ...items![at] })));
  }
  async function store(next: FieldDef[], message: string) {
    const ok = await fields.save({ items: next }, { defs: next.map((d) => ({ key: d.key || undefined, label: d.label.trim(), type: d.type, options: d.options.map((o) => o.trim()).filter(Boolean) })) });
    if (!ok) return;
    show(null);
    toast({ message, tone: "success" });
  }
  function save() {
    if (!draft) return;
    if (!draft.label.trim()) return toast({ message: "Escribe qué quieres anotar.", tone: "error" });
    if (draft.type === "select" && draft.options.filter((o) => o.trim()).length < 2) return toast({ message: "Escribe al menos dos opciones, separadas por comas.", tone: "error" });
    void store(open === "new" ? [...items!, draft] : items!.map((d, at) => (at === open ? draft : d)), "Guardado.");
  }

  const editor = draft ? (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <Field label="¿Qué quieres anotar?"><Input value={draft.label} maxLength={40} placeholder="Previsión" onChange={(e) => setDraft({ ...draft, label: e.target.value })} /></Field>
      <Choice label="¿Cómo se llena?" value={draft.type} options={TYPES} onChange={(type) => setDraft({ ...draft, type })} />
      {draft.type === "select" ? <Field label="Opciones" hint="Separadas por comas."><Input value={draft.options.join(",")} placeholder="Fonasa, Isapre, Particular" onChange={(e) => setDraft({ ...draft, options: e.target.value.split(",") })} /></Field> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" loading={fields.state === "saving"}>Guardar</Button>
        <Button variant="ghost" onClick={() => show(null)}>Cancelar</Button>
        {typeof open === "number" ? <Button variant="ghost" icon={Trash2} className="ml-auto !text-danger" onClick={async () => { if (await confirm({ title: `¿Quitar «${items[open].label}»?`, message: "Deja de verse en los contactos. Lo que ya anotaste no se borra: vuelve si lo agregas con el mismo nombre.", confirmLabel: "Quitar", tone: "danger" })) void store(items.filter((_, at) => at !== open), "Dato quitado."); }}>Quitar</Button> : null}
      </div>
    </form>
  ) : null;
  const ideas = IDEAS.filter((x) => !items.some((d) => d.label.toLowerCase() === x.label.toLowerCase()));

  return (
    <SettingPage id="contact-fields" state={fields.state}>
      <SettingCard title="Datos que quieres anotar" hint="Aparecen en cada contacto. No pongas aquí datos de salud: esos van en la ficha." action={open !== "new" && items.length < 30 ? <Button variant="secondary" icon={Plus} onClick={() => show("new")}>Agregar dato</Button> : null}>
        {open === "new" ? <div className="rounded-2xl border border-accent/50 bg-white p-4">{editor}</div> : null}
        {items.length ? (
          <ItemList label="Datos">
            {items.map((d, at) => <ItemRow key={d.key || at} title={d.label} detail={typeLabel(d)} open={open === at} onToggle={() => show(open === at ? null : at)}>{editor}</ItemRow>)}
          </ItemList>
        ) : null}
        {ideas.length && open === null && items.length < 5 ? (
          <div>
            <p className="text-[14.5px] text-ink-2">{items.length ? "Otras ideas:" : "Todavía no tienes. Parte con una de estas:"}</p>
            <div className="mt-2.5 flex flex-wrap gap-2">{ideas.map((x) => <button key={x.label} type="button" onClick={() => show("new", { ...x })} className="h-10 rounded-full border border-slate-200 bg-white px-4 text-[14px] font-medium text-ink transition hover:border-accent">+ {x.label}</button>)}</div>
          </div>
        ) : null}
      </SettingCard>

      <SettingCard title="Etiquetas" hint="Se crean solas: escribe una en cualquier contacto y queda para todo el equipo." action={<Link href="/crm/contactos" className="inline-flex h-11 items-center rounded-full border border-slate-200 bg-white px-5 text-[14.5px] font-semibold text-ink transition hover:border-accent">Ir a Contactos</Link>}>
        {tags.length ? <ul className="flex flex-wrap gap-2">{tags.map((t) => <li key={t} className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-[14px] text-ink">{t}</li>)}</ul> : null}
      </SettingCard>
    </SettingPage>
  );
}
