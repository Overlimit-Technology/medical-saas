"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Handshake, Plus, Trash2 } from "lucide-react";
import { AGREEMENT_KINDS, AGREEMENT_KIND_LABEL, type AgreementKind, type CoverageKind } from "@/lib/agreements/coverage";
import { chileDateString } from "@/lib/chileTime";
import { PlanGate } from "@/presentation/plans/PlanGate";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { Button, DateField, Field, Input, Select, Textarea, formatCLP } from "@/presentation/ui";
import { AutoInput, Choice, ItemList, ItemRow, SettingCard, SettingPage, SettingWait, linkButton, request, useSetting, withCurrent } from "../kit";

type Tariff = { id: string; treatmentId: string | null; treatmentName: string | null; listPrice: number | null; price: number | null; coverageKind: CoverageKind; coverageValue: number; copay: number | null; validFrom: string; validTo: string | null };
type Agreement = { id: string; name: string; kind: AgreementKind; taxId: string | null; contactName: string | null; contactEmail: string | null; contactPhone: string | null; paymentTermDays: number; notes: string | null; active: boolean; patients: number; owed: number; tariffs: Tariff[] };
type Treatment = { id: string; name: string; price: number };

/** Quién paga qué, como lo diría una persona. */
type Mode = "PERCENT" | "AMOUNT" | "COPAY";
type Rule = { mode: Mode; value: string; price: string; from: string; to: string };
const MODES: { value: Mode; label: string; hint: string }[] = [
  { value: "PERCENT", label: "Una parte del precio", hint: "El convenio paga, por ejemplo, el 70 %." },
  { value: "AMOUNT", label: "Un monto fijo", hint: "El convenio paga, por ejemplo, $15.000 por atención." },
  { value: "COPAY", label: "Todo, menos un copago", hint: "El paciente paga siempre lo mismo y el convenio el resto." },
];
const TERMS = [{ value: 0, label: "Al tiro" }, { value: 30, label: "30 días" }, { value: 60, label: "60 días" }, { value: 90, label: "90 días" }];

const today = () => chileDateString(new Date());
const newRule = (): Rule => ({ mode: "PERCENT", value: "", price: "", from: today(), to: "" });
const ruleOf = (t: Tariff): Rule => ({ mode: t.copay !== null ? "COPAY" : t.coverageKind, value: String(t.copay ?? t.coverageValue), price: t.price === null ? "" : String(t.price), from: t.validFrom, to: t.validTo ?? "" });
const day = (iso: string) => new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "long", year: iso.slice(0, 4) === today().slice(0, 4) ? undefined : "numeric", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));

export function ruleText(t: Pick<Tariff, "coverageKind" | "coverageValue" | "copay">) {
  if (t.copay !== null) return `El paciente paga ${formatCLP(t.copay)} y el convenio el resto`;
  if (t.coverageKind === "AMOUNT") return `El convenio paga ${formatCLP(t.coverageValue)}`;
  return t.coverageValue >= 100 ? "El convenio paga todo" : `El convenio paga el ${t.coverageValue} %`;
}
/** La fecha solo se nombra cuando importa: si todavía no empieza, si termina o si ya terminó. */
function whenText(t: Pick<Tariff, "validFrom" | "validTo">) {
  const now = today();
  if (t.validTo && t.validTo < now) return `Terminó el ${day(t.validTo)}`;
  if (t.validFrom > now) return `Empieza el ${day(t.validFrom)}`;
  return t.validTo ? `Hasta el ${day(t.validTo)}` : "";
}
function body(rule: Rule, treatmentId: string | null) {
  const value = Number(rule.value);
  return { treatmentId, price: rule.price ? Number(rule.price) : null, coverageKind: rule.mode === "AMOUNT" ? "AMOUNT" : "PERCENT", coverageValue: rule.mode === "COPAY" ? 0 : value, copay: rule.mode === "COPAY" ? value : null, validFrom: rule.from, validTo: rule.to || null };
}
function ruleProblem(rule: Rule) {
  if (rule.value === "") return rule.mode === "COPAY" ? "Escribe cuánto paga el paciente." : "Escribe cuánto paga el convenio.";
  if (rule.mode === "PERCENT" && Number(rule.value) > 100) return "El porcentaje va de 0 a 100.";
  return null;
}

/** Atención y servicios › Convenios: con quién y cuánto paga cada uno. */
export default function AgreementsSettings() {
  return (
    <PlanGate feature="agreements">
      <Agreements />
    </PlanGate>
  );
}

function Agreements() {
  const list = useSetting("/api/agreements?todos=1", (j) => ({ items: (j.items as Agreement[]) ?? [] }));
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    void request<{ data?: { treatments?: Treatment[] } }>("/api/caja/catalogo").then((r) => r.ok && setTreatments(r.data.data?.treatments ?? []));
  }, []);

  const items = list.value?.items;
  if (!items) {
    return (
      <SettingPage id="agreements">
        <SettingWait error={list.error} onRetry={() => void list.load()} shape="list" />
      </SettingPage>
    );
  }
  const owed = items.reduce((sum, a) => sum + a.owed, 0);
  const active = items.filter((a) => a.active);
  const old = items.filter((a) => !a.active);
  const row = (a: Agreement) => {
    const general = a.tariffs.find((t) => t.treatmentId === null);
    return (
      <ItemRow
        key={a.id}
        title={a.name}
        detail={[general ? ruleText(general) : a.tariffs.length ? "Solo algunos tratamientos" : "Falta decir cuánto paga", `${a.patients} ${a.patients === 1 ? "paciente" : "pacientes"}`].join(" · ")}
        open={open === a.id}
        onToggle={() => setOpen(open === a.id ? null : a.id)}
        muted={!a.active}
        trailing={a.owed ? <span className="hidden whitespace-nowrap text-[14px] font-semibold text-ink sm:block">Te debe {formatCLP(a.owed)}</span> : null}
      >
        <Detail agreement={a} treatments={treatments} reload={list.load} />
      </ItemRow>
    );
  };

  return (
    <SettingPage id="agreements">
      <SettingCard title="¿Con quién tienes convenio?" hint="Al cobrar, la caja calcula sola cuánto paga el paciente y cuánto te debe el convenio." action={adding || !items.length ? null : <Button icon={Plus} onClick={() => setAdding(true)}>Agregar convenio</Button>}>
        {adding || !items.length ? <NewAgreement onCancel={items.length ? () => setAdding(false) : undefined} onDone={async (id) => { setAdding(false); await list.load(); setOpen(id); }} /> : null}
        {active.length ? <ItemList label="Convenios">{active.map(row)}</ItemList> : null}
        {old.length ? (
          <details>
            <summary className="cursor-pointer text-[14.5px] font-medium text-ink-2">Los que ya no usas ({old.length})</summary>
            <div className="mt-3"><ItemList label="Convenios que ya no usas">{old.map(row)}</ItemList></div>
          </details>
        ) : null}
      </SettingCard>
      {owed ? (
        <SettingCard icon={Handshake} title={`Te deben ${formatCLP(owed)}`} hint="Suma de lo que los convenios todavía no pagan." action={<Link href="/reportes/convenios" className={linkButton()}>Ver el detalle</Link>} />
      ) : null}
    </SettingPage>
  );
}

/** Crear el convenio y decir cuánto paga, en un solo paso. */
function NewAgreement({ onCancel, onDone }: { onCancel?: () => void; onDone: (id: string) => Promise<void> }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<AgreementKind>("ISAPRE");
  const [rule, setRule] = useState(newRule);
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!name.trim()) return toast({ message: "Escribe el nombre del convenio.", tone: "error" });
    const bad = ruleProblem(rule);
    if (bad) return toast({ message: bad, tone: "error" });
    setBusy(true);
    const made = await request<{ item?: { id: string }; id?: string }>("/api/agreements", "POST", { name: name.trim(), kind, paymentTermDays: 30 });
    const id = made.ok ? (made.data.item?.id ?? made.data.id) : undefined;
    if (!made.ok || !id) {
      setBusy(false);
      return toast({ message: made.ok ? "No se pudo crear. Intenta otra vez." : made.error, tone: "error" });
    }
    const res = await request(`/api/agreements/${id}/tariffs`, "POST", body(rule, null));
    setBusy(false);
    toast(res.ok ? { message: `Convenio con ${name.trim()} listo. Ahora elígelo en la ficha de cada paciente.`, tone: "success" } : { message: `El convenio quedó creado, pero no cuánto paga: ${res.error}`, tone: "error" });
    await onDone(id);
  }
  return (
    <form className="flex flex-col gap-5 rounded-2xl border border-accent/50 bg-white p-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <Field label="Nombre"><Input value={name} maxLength={80} placeholder="Isapre Colmena" onChange={(e) => setName(e.target.value)} /></Field>
      <Choice label="¿Qué es?" value={kind} options={AGREEMENT_KINDS.map((k) => ({ value: k, label: AGREEMENT_KIND_LABEL[k] }))} onChange={setKind} />
      <RuleForm rule={rule} set={setRule} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy}>Guardar convenio</Button>
        {onCancel ? <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancelar</Button> : null}
      </div>
    </form>
  );
}

const pesos = (v: string) => (v ? Number(v).toLocaleString("es-CL") : "");

function RuleForm({ rule, set, listPrice }: { rule: Rule; set: (r: Rule) => void; listPrice?: number | null }) {
  const [more, setMore] = useState(Boolean(rule.price || rule.to || rule.from > today()));
  const percent = rule.mode === "PERCENT";
  const value = Number(rule.value);
  return (
    <>
      <Choice cards label="¿Qué paga el convenio?" value={rule.mode} options={MODES} onChange={(mode) => set({ ...rule, mode, value: "" })} />
      <div className="flex flex-wrap items-end gap-3">
        <Field label={rule.mode === "COPAY" ? "El paciente paga ($)" : percent ? "El convenio paga (%)" : "El convenio paga ($)"} className="w-[200px]">
          <Input inputMode="numeric" value={percent ? rule.value : pesos(rule.value)} placeholder={percent ? "70" : rule.mode === "COPAY" ? "5.000" : "15.000"} onChange={(e) => set({ ...rule, value: e.target.value.replace(/\D/g, "").slice(0, percent ? 3 : 8) })} />
        </Field>
        {percent && rule.value && value <= 100 ? <p className="pb-2.5 text-[14.5px] text-ink-2">El paciente paga el {100 - value} %.</p> : null}
      </div>
      {more ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Precio especial ($)" hint={listPrice ? `Vacío: ${formatCLP(listPrice)}` : "Vacío: el precio normal"}><Input inputMode="numeric" value={pesos(rule.price)} onChange={(e) => set({ ...rule, price: e.target.value.replace(/\D/g, "").slice(0, 8) })} /></Field>
          <Field label="Desde"><DateField value={rule.from} onChange={(from) => set({ ...rule, from: from || today() })} /></Field>
          <Field label="Hasta" hint="Vacío: no termina"><DateField value={rule.to} onChange={(to) => set({ ...rule, to })} /></Field>
        </div>
      ) : (
        <button type="button" onClick={() => setMore(true)} className="self-start text-[14.5px] font-semibold text-accent-strong hover:underline">Tiene otro precio o una fecha de término</button>
      )}
    </>
  );
}

function Detail({ agreement: a, treatments, reload }: { agreement: Agreement; treatments: Treatment[]; reload: () => Promise<void> }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<string | null>(null);
  const [rule, setRule] = useState(newRule);
  const [treatmentId, setTreatmentId] = useState("");
  const [busy, setBusy] = useState(false);
  const generals = a.tariffs.filter((t) => t.treatmentId === null);
  const special = a.tariffs.filter((t) => t.treatmentId !== null);
  const url = `/api/agreements/${a.id}`;

  function edit(id: string | null, tariff?: Tariff) {
    setEditing(id);
    setTreatmentId(tariff?.treatmentId ?? "");
    setRule(tariff ? ruleOf(tariff) : newRule());
  }
  async function saveRule(forOne: boolean) {
    const bad = forOne && !treatmentId ? "Elige el tratamiento." : ruleProblem(rule);
    if (bad) return toast({ message: bad, tone: "error" });
    setBusy(true);
    const exists = a.tariffs.some((t) => t.id === editing);
    const res = await request(exists ? `${url}/tariffs/${editing}` : `${url}/tariffs`, exists ? "PATCH" : "POST", body(rule, forOne ? treatmentId : null));
    setBusy(false);
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    setEditing(null);
    await reload();
    toast({ message: "Guardado. Lo que ya cobraste no cambia.", tone: "success" });
  }
  async function removeRule(t: Tariff) {
    if (!(await confirm({ title: `¿Quitar «${t.treatmentName ?? "Todos los tratamientos"}»?`, message: t.treatmentId && generals.length ? "Desde ahora se cobra igual que los demás tratamientos. Lo que ya cobraste no cambia." : "Desde ahora lo paga todo el paciente. Lo que ya cobraste no cambia.", confirmLabel: "Quitar", tone: "danger" }))) return;
    const res = await request(`${url}/tariffs/${t.id}`, "DELETE");
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    await reload();
  }
  async function patch(change: Partial<Agreement>) {
    const n = { ...a, ...change };
    const res = await request(url, "PATCH", { name: n.name, kind: n.kind, taxId: n.taxId || null, contactName: n.contactName || null, contactEmail: n.contactEmail || null, contactPhone: n.contactPhone || null, paymentTermDays: n.paymentTermDays, notes: n.notes || null, active: n.active });
    if (!res.ok) {
      toast({ message: res.error, tone: "error" });
      return false;
    }
    await reload();
    return true;
  }
  const form = (forOne: boolean) => (
    <form className="flex flex-col gap-5 rounded-2xl border border-accent/50 bg-white p-4" onSubmit={(e) => { e.preventDefault(); void saveRule(forOne); }}>
      {forOne ? <Field label="Tratamiento"><Select value={treatmentId} onChange={setTreatmentId} searchable ariaLabel="Tratamiento" placeholder="Elige uno" options={treatments.map((t) => ({ value: t.id, label: t.name, hint: formatCLP(t.price) }))} /></Field> : null}
      <RuleForm rule={rule} set={setRule} listPrice={treatments.find((t) => t.id === treatmentId)?.price} />
      <div className="flex gap-2"><Button type="submit" loading={busy}>Guardar</Button><Button variant="ghost" onClick={() => edit(null)} disabled={busy}>Cancelar</Button></div>
    </form>
  );
  const line = (t: Tariff, title: string, gone = false) =>
    editing === t.id ? <div key={t.id}>{form(t.treatmentId !== null)}</div> : (
      <div key={t.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl border border-slate-200 bg-white px-4 py-3">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-ink">{title}</p>
          <p className="text-[14px] text-ink-2">{gone ? "Ese tratamiento ya no existe: puedes quitar esta línea." : [ruleText(t), t.price !== null ? `precio especial ${formatCLP(t.price)}` : "", whenText(t)].filter(Boolean).join(" · ")}</p>
        </div>
        <span className="flex gap-1">
          {gone ? null : <Button size="sm" variant="secondary" onClick={() => edit(t.id, t)}>Cambiar</Button>}
          <Button size="sm" variant="ghost" onClick={() => void removeRule(t)}>Quitar</Button>
        </span>
      </div>
    );

  return (
    <>
      <div className="flex flex-col gap-2.5">
        {generals.map((t) => line(t, special.length ? "Todos los demás tratamientos" : "Todos los tratamientos"))}
        {special.map((t) => line(t, t.treatmentName ?? "Tratamiento", !treatments.some((x) => x.id === t.treatmentId) && t.treatmentName === "Prestación eliminada"))}
        {editing === "general" ? form(false) : null}
        {editing === "special" ? form(true) : null}
        {editing === null && a.active ? (
          <div className="flex flex-wrap gap-2">
            {generals.length ? null : <Button variant="secondary" icon={Plus} onClick={() => edit("general")}>Decir cuánto paga</Button>}
            <Button variant="ghost" icon={Plus} onClick={() => edit("special")}>Un tratamiento con otro trato</Button>
          </div>
        ) : null}
      </div>
      <details className="border-t border-slate-200/80 pt-4">
        <summary className="cursor-pointer text-[14.5px] font-semibold text-ink">Datos y contacto</summary>
        <div className="mt-4 flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nombre"><AutoInput value={a.name} maxLength={80} onSave={(name) => patch({ name })} /></Field>
            <Field label="RUT"><AutoInput emptyOk value={a.taxId ?? ""} maxLength={20} placeholder="76.123.456-7" onSave={(taxId) => patch({ taxId })} /></Field>
            <Field label="Con quién hablas"><AutoInput emptyOk value={a.contactName ?? ""} maxLength={80} onSave={(contactName) => patch({ contactName })} /></Field>
            <Field label="Teléfono"><AutoInput emptyOk value={a.contactPhone ?? ""} maxLength={30} inputMode="tel" onSave={(contactPhone) => patch({ contactPhone })} /></Field>
            <Field label="Correo" className="sm:col-span-2"><AutoInput emptyOk value={a.contactEmail ?? ""} maxLength={120} type="email" onSave={(contactEmail) => patch({ contactEmail })} /></Field>
          </div>
          <Choice label="¿Cuánto se demora en pagarte?" value={a.paymentTermDays} options={withCurrent(TERMS, a.paymentTermDays, (v) => `${v} días`)} onChange={(paymentTermDays) => void patch({ paymentTermDays })} />
          <Notes value={a.notes ?? ""} onSave={(notes) => patch({ notes })} />
        </div>
      </details>
      <Button variant="ghost" icon={a.active ? Trash2 : undefined} className={a.active ? "self-start !text-danger" : "self-start"} onClick={async () => {
        if (a.active && !(await confirm({ title: `¿Dejar de usar «${a.name}»?`, message: "No se podrá elegir en pacientes nuevos ni en cobros. Lo que te deben sigue pendiente, y puedes volver a usarlo cuando quieras.", confirmLabel: "Dejar de usar" }))) return;
        void patch({ active: !a.active });
      }}>{a.active ? "Dejar de usar este convenio" : "Volver a usar este convenio"}</Button>
    </>
  );
}

function Notes({ value, onSave }: { value: string; onSave: (v: string) => Promise<boolean> }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return <Field label="Notas"><Textarea rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => text.trim() !== value && void onSave(text.trim()).then((ok) => { if (!ok) setText(value); })} /></Field>;
}
