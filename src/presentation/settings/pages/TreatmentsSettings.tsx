"use client";

import { useRef, useState } from "react";
import { Plus, Search, Trash2 } from "lucide-react";
import { FONASA_CODES, FONASA_CODE_PATTERN, fonasaLabel } from "@/lib/fonasa";
import type { Treatment } from "@/domain/treatments/entities/Treatment";
import { LinkIfAllowed } from "@/presentation/shell/LinkIfAllowed";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { Button, Field, Input, Select, formatCLP, normalizeText } from "@/presentation/ui";
import { AutoInput, Choice, ItemList, ItemRow, SettingCard, SettingPage, SettingWait, request, useSetting, withCurrent } from "../kit";

const PAGE = 15;
const CONTROL = [{ value: 0, label: "No avisar" }, { value: 30, label: "1 mes" }, { value: 90, label: "3 meses" }, { value: 120, label: "4 meses" }, { value: 180, label: "6 meses" }, { value: 365, label: "1 año" }];
const FONASA = [
  { value: "", label: "Sin código" },
  ...FONASA_CODES.map((c) => ({ value: c.code, label: c.name, hint: c.code })),
  { value: "other", label: "Otro código" },
];

const controlText = (days: number) => CONTROL.find((c) => c.value === days)?.label ?? `${days} días`;

type Areas = Array<{ key: string; name: string }>;

/** Lo que tiene de especial un tratamiento, en una línea. Nada si no tiene nada. */
function details(t: Treatment, areas: Areas) {
  const parts: string[] = [];
  const area = areas.length > 1 ? areas.find((a) => a.key === t.area) : null;
  if (area) parts.push(area.name);
  if (t.depositMode && t.depositValue) parts.push(`Abono de ${t.depositMode === "PERCENT" ? `${t.depositValue} %` : formatCLP(t.depositValue)}`);
  if (t.controlEveryDays) parts.push(`Control: ${controlText(t.controlEveryDays)}`);
  if (t.fonasaCode) parts.push(`Fonasa ${t.fonasaCode}`);
  return parts.join(" · ");
}

/** Atención y servicios › Tratamientos y precios: el precio se cambia en la misma lista. */
export default function TreatmentsSettings() {
  const toast = useToast();
  const confirm = useConfirm();
  const list = useSetting("/api/treatments", (j) => ({ items: ((j.items as Treatment[]) ?? []).map((t) => ({ ...t, price: Math.round(Number(t.price)) })), areas: (j.areas as Areas) ?? [] }));
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const items = list.value?.items;

  if (!items) {
    return (
      <SettingPage id="treatments">
        <SettingWait error={list.error} onRetry={() => void list.load()} shape="list" />
      </SettingPage>
    );
  }

  const q = normalizeText(query.trim());
  const found = q ? items.filter((t) => normalizeText(t.name).includes(q) || (t.fonasaCode ?? "").includes(q)) : items;
  const shown = all || q ? found : found.slice(0, PAGE);

  async function add() {
    if (!name.trim()) return nameRef.current?.focus();
    if (!price) return toast({ message: "Escribe el precio. Si es gratis, pon 0.", tone: "error" });
    setBusy(true);
    const res = await request("/api/treatments", "POST", { name: name.trim(), price: Number(price) });
    setBusy(false);
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    toast({ message: `«${name.trim()}» agregado.`, tone: "success" });
    setName("");
    setPrice("");
    await list.load();
    nameRef.current?.focus();
  }
  /** Guarda un cambio de un tratamiento; el servidor pide siempre la ficha completa. */
  async function update(t: Treatment, patch: Partial<Treatment>) {
    const n = { ...t, ...patch };
    const res = await request(`/api/treatments/${t.id}`, "PUT", { name: n.name, price: n.price, fonasaCode: n.fonasaCode || null, controlEveryDays: n.controlEveryDays || null, depositMode: n.depositMode || null, depositValue: n.depositMode ? n.depositValue : null, area: n.area ?? null });
    if (!res.ok) {
      toast({ message: res.error, tone: "error" });
      return false;
    }
    list.setValue((v) => (v ? { ...v, items: v.items.map((x) => (x.id === t.id ? n : x)) } : v));
    return true;
  }
  async function remove(t: Treatment) {
    if (!(await confirm({ title: `¿Dejar de ofrecer «${t.name}»?`, message: "Ya no se podrá agendar ni cobrar. Quienes ya se lo hicieron lo conservan en su historial.", confirmLabel: "Dejar de ofrecer", tone: "danger" }))) return;
    const res = await request(`/api/treatments/${t.id}`, "DELETE");
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    setOpen(null);
    await list.load();
    toast({ message: `«${t.name}» ya no se ofrece.`, tone: "success" });
  }

  return (
    <SettingPage id="treatments">
      <SettingCard title="Agregar un tratamiento">
        <form className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_150px_auto]" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <Field label="Nombre"><Input ref={nameRef} value={name} maxLength={120} placeholder="Limpieza facial" onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Precio ($)"><Input value={price ? Number(price).toLocaleString("es-CL") : ""} inputMode="numeric" placeholder="35.000" onChange={(e) => setPrice(e.target.value.replace(/\D/g, "").slice(0, 8))} /></Field>
          <Button type="submit" icon={Plus} loading={busy}>Agregar</Button>
        </form>
      </SettingCard>

      {items.length ? (
        <SettingCard title={items.length === 1 ? "1 tratamiento" : `${items.length} tratamientos`} hint="Cambia el precio ahí mismo. Toca un nombre para pedir abono o avisar del control.">
          {items.length > 8 ? (
            <label className="relative block">
              <span className="sr-only">Buscar un tratamiento</span>
              <Search className="pointer-events-none absolute left-4 top-1/2 z-10 h-[18px] w-[18px] -translate-y-1/2 text-ink-3" aria-hidden />
              <Input type="search" value={query} placeholder="Buscar" className="pl-11" onChange={(e) => setQuery(e.target.value)} />
            </label>
          ) : null}
          <ItemList label="Tratamientos">
            {shown.map((t) => (
              <ItemRow
                key={t.id}
                title={t.name}
                detail={details(t, list.value?.areas ?? []) || undefined}
                open={open === t.id}
                onToggle={() => setOpen(open === t.id ? null : t.id)}
                trailing={<AutoInput money value={String(t.price)} aria-label={`Precio de ${t.name}`} onSave={(v) => update(t, { price: Number(v) })} className="w-[128px] shrink-0" />}
              >
                <Editor item={t} areas={list.value?.areas ?? []} update={(patch) => update(t, patch)} remove={() => void remove(t)} />
              </ItemRow>
            ))}
          </ItemList>
          {!found.length ? <p className="text-[14.5px] text-ink-2">No hay ninguno que se llame así.</p> : null}
          {shown.length < found.length ? <Button variant="ghost" className="self-start" onClick={() => setAll(true)}>Ver los {found.length - shown.length} que faltan</Button> : null}
        </SettingCard>
      ) : null}
    </SettingPage>
  );
}

function Editor({ item: t, areas, update, remove }: { item: Treatment; areas: Areas; update: (patch: Partial<Treatment>) => Promise<boolean>; remove: () => void }) {
  const known = !t.fonasaCode || Boolean(fonasaLabel(t.fonasaCode));
  const [other, setOther] = useState(!known);
  const toast = useToast();
  const mode = t.depositMode ?? "";
  return (
    <>
      <Field label="Nombre"><AutoInput value={t.name} maxLength={120} onSave={(name) => update({ name })} /></Field>
      {areas.length > 1 ? (
        <Choice
          label="¿Quién lo hace?"
          hint="Así sale solo con esos profesionales al agendar, y la persona puede elegirlo al reservar por internet."
          value={areas.some((a) => a.key === t.area) ? (t.area as string) : ""}
          options={[{ value: "", label: "Cualquiera" }, ...areas.map((a) => ({ value: a.key, label: a.name }))]}
          onChange={(v) => void update({ area: v || null })}
        />
      ) : null}
      <div className="flex flex-col gap-3">
        <Choice
          label="¿Pedir un abono al reservar por internet?"
          hint={<>Si no lo pagan a tiempo, la hora se libera. Funciona si tienes <LinkIfAllowed href="/configuracion/pagos">pagos por internet</LinkIfAllowed>.</>}
          value={mode}
          options={[{ value: "", label: "No" }, { value: "FIXED", label: "Un monto fijo" }, { value: "PERCENT", label: "Una parte del precio" }]}
          onChange={(v) => void update(v ? { depositMode: v, depositValue: v === "PERCENT" ? 30 : Math.max(1000, Math.round((t.price * 0.3) / 1000) * 1000) } : { depositMode: null, depositValue: null })}
        />
        {mode === "FIXED" ? <AutoInput money key="f" value={String(t.depositValue ?? "")} aria-label="Monto del abono" onSave={(v) => update({ depositValue: Number(v) })} className="w-[160px]" /> : null}
        {mode === "PERCENT" ? <Choice label="¿Cuánto?" value={t.depositValue ?? 30} options={withCurrent([20, 30, 50, 100].map((v) => ({ value: v, label: v === 100 ? "Todo" : `${v} %` })), t.depositValue ?? 30, (v) => `${v} %`)} onChange={(depositValue) => void update({ depositValue })} /> : null}
      </div>
      <Choice
        label="¿Cada cuánto debería volver?"
        hint="Si se pasa del plazo sin hora tomada, aparece una tarea para llamarlo."
        value={t.controlEveryDays ?? 0}
        options={withCurrent(CONTROL, t.controlEveryDays ?? 0, (v) => `${v} días`)}
        onChange={(v) => void update({ controlEveryDays: v || null })}
      />
      <Field label="Código Fonasa" hint="Solo si atiendes con bono.">
        <Select value={other ? "other" : (t.fonasaCode ?? "")} options={FONASA} searchable ariaLabel="Código Fonasa" onChange={(v) => { setOther(v === "other"); if (v !== "other") void update({ fonasaCode: v || null }); }} />
      </Field>
      {other ? (
        <Field label="Escribe el código" hint="Son 7 números.">
          <AutoInput value={t.fonasaCode ?? ""} inputMode="numeric" maxLength={7} placeholder="0601001" className="max-w-[200px]" onSave={async (v) => {
            if (FONASA_CODE_PATTERN.test(v)) return update({ fonasaCode: v });
            toast({ message: "El código Fonasa tiene 7 números.", tone: "error" });
            return false;
          }} />
        </Field>
      ) : null}
      <Button variant="ghost" icon={Trash2} className="self-start !text-danger" onClick={remove}>Dejar de ofrecer</Button>
    </>
  );
}
