"use client";

import Link from "next/link";
import { useState } from "react";
import { Facebook } from "lucide-react";
import { FIELD_TARGET_LABEL, targetFor, type FieldTarget } from "@/lib/crm/leadAds";
import { useToast } from "@/presentation/common/dialogs";
import { Field, Select } from "@/presentation/ui";
import { Switch } from "@/presentation/ui/Switch";
import { ItemList, ItemRow, SettingCard, SettingPage, SettingWait, useSetting, type SaveState } from "../kit";

type Option = { id: string; label: string };
type Config = { columnId: string | null; ownerUserId: string | null; fieldMap: Record<string, FieldTarget>; active: boolean };
type Form = { id: string; name: string; leads: number; questions: Array<{ key: string; label: string }>; config: Config };
type Data = { page: { id: string; name: string | null } | null; forms: Form[]; problem: string | null; columns: Option[]; members: Option[] };
const TARGETS = (Object.keys(FIELD_TARGET_LABEL) as FieldTarget[]).map((value) => ({ value, label: FIELD_TARGET_LABEL[value] }));

/** Ventas › Formularios de anuncios: a qué etapa llega cada persona y quién la atiende. Todo se guarda solo. */
export default function AdFormsSettings() {
  const toast = useToast();
  const { value: d, setValue, error, load } = useSetting<Data>("/api/crm/lead-ads", (j) => ({ page: j.page as Data["page"], forms: (j.forms as Form[]) ?? [], problem: j.error ?? null, columns: (j.columns as Option[]) ?? [], members: (j.members as Option[]) ?? [] }));
  const [open, setOpen] = useState<string | null>(null);
  const [state, setState] = useState<SaveState>("idle");

  async function change(form: Form, patch: Partial<Config>) {
    if (!d?.page) return;
    const put = (config: Config) => setValue((x) => (x ? { ...x, forms: x.forms.map((f) => (f.id === form.id ? { ...f, config } : f)) } : x));
    const config = { ...form.config, ...patch };
    put(config);
    setState("saving");
    const res = await fetch("/api/crm/lead-ads", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ formId: form.id, pageId: d.page.id, name: form.name, ...config }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (j?.ok) return setState("saved");
    put(form.config);
    setState("error");
    toast({ message: j?.error ?? "No se guardó. Revisa tu conexión e intenta otra vez.", tone: "error" });
  }

  if (!d) return <SettingPage id="ad-forms"><SettingWait error={error} onRetry={load} shape="list" /></SettingPage>;
  const stage = (id: string | null) => d.columns.find((c) => c.id === id)?.label ?? "la primera etapa";

  return (
    <SettingPage id="ad-forms" state={state}>
      {!d.page ? (
        <SettingCard icon={Facebook} title="Primero conecta tu página de Facebook" hint="Desde ahí llegan solas las personas que llenan el formulario de tus anuncios, en Facebook y en Instagram.">
          <Link href="/configuracion/conexiones" className="inline-flex h-11 items-center self-start rounded-full bg-accent px-5 text-[15px] font-semibold text-on-accent transition hover:brightness-95">Conectar Facebook</Link>
        </SettingCard>
      ) : d.problem ? (
        <SettingCard tone="warning" title="No pudimos leer tus formularios">
          <p className="-mt-3 text-[14.5px] text-ink-2">{d.problem}</p>
          <Link href="/configuracion/conexiones" className="self-start text-[14.5px] font-semibold text-accent-strong hover:underline">Revisar la conexión</Link>
        </SettingCard>
      ) : !d.forms.length ? (
        <SettingCard icon={Facebook} title="Tu página todavía no tiene formularios" hint="Cuando crees un anuncio con formulario en Facebook, aparece aquí solo." />
      ) : (
        <SettingCard title={`Formularios de ${d.page.name ?? "tu página"}`} hint="Cada persona que llena uno llega a Interesados.">
          <ItemList label="Formularios">
            {d.forms.map((f) => (
              <ItemRow key={f.id} title={f.name} detail={f.config.active ? `${f.leads.toLocaleString("es-CL")} ${f.leads === 1 ? "persona" : "personas"} · llegan a ${stage(f.config.columnId)}` : "Apagado: no se traen"} muted={!f.config.active} open={open === f.id} onToggle={() => setOpen(open === f.id ? null : f.id)} trailing={<Switch checked={f.config.active} label={`Traer a quienes llenan ${f.name}`} onChange={(active) => void change(f, { active })} />}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="¿A qué etapa llegan?"><Select value={f.config.columnId ?? ""} options={[{ value: "", label: "A la primera" }, ...d.columns.map((c) => ({ value: c.id, label: c.label }))]} onChange={(v) => void change(f, { columnId: v || null })} /></Field>
                  <Field label="¿Quién les responde?"><Select value={f.config.ownerUserId ?? ""} options={[{ value: "", label: "Cualquiera del equipo" }, ...d.members.map((m) => ({ value: m.id, label: m.label }))]} onChange={(v) => void change(f, { ownerUserId: v || null })} /></Field>
                </div>
                {f.questions.length ? (
                  <details className="text-[14.5px] text-ink-2">
                    <summary className="cursor-pointer font-medium text-ink">Dónde se guarda cada respuesta</summary>
                    <ul className="mt-3 flex flex-col gap-2.5">
                      {f.questions.map((q) => (
                        <li key={q.key} className="grid items-center gap-2 sm:grid-cols-[1fr_180px]">
                          <span className="text-[15px] text-ink">{q.label}</span>
                          <Select ariaLabel={`Dónde se guarda «${q.label}»`} searchable={false} value={targetFor(q.key, f.config.fieldMap)} options={TARGETS} onChange={(v) => void change(f, { fieldMap: { ...f.config.fieldMap, [q.key]: v as FieldTarget } })} />
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </ItemRow>
            ))}
          </ItemList>
        </SettingCard>
      )}
    </SettingPage>
  );
}
