"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Paperclip, Plus, Trash2, X } from "lucide-react";
import { chileDateString } from "@/lib/chileTime";
import { MAINTENANCE_KINDS, maintenanceKindLabel } from "@/lib/resources/maintenance";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { Badge, Button, Chip, DateField, Field, Input, Select, Textarea, cn, formatCLP } from "@/presentation/ui";
import { AutoInput, Banner, Choice, Fold, ItemList, ItemRow, SettingCard, SettingPage, SettingWait, ToggleRow, request } from "../kit";

type Kind = "BOX" | "ROOM" | "EQUIPMENT";
type Light = "ok" | "soon" | "overdue";
type Item = { id: string; name: string; kind: Kind; status: "ACTIVE" | "MAINTENANCE"; units: number; treatments: number; nextMaintenance: string | null; maintenanceState: Light | null };
type Need = { id: string; name: string; requirements: Array<{ slot: number; options: Array<{ resourceId: string; name: string }> }> };
type Detail = {
  resource: { name: string; kind: Kind; brand: string | null; model: string | null; serialNumber: string | null; maintenanceEveryDays: number | null; box: string | null; hasPhoto: boolean };
  nextDue: string | null;
  state: Light | null;
  history: Array<{ id: string; performedAt: string; kind: string; provider: string | null; cost: number | null; notes: string | null; hasCertificate: boolean }>;
};

const KIND: Record<Kind, string> = { BOX: "Box", ROOM: "Sala", EQUIPMENT: "Equipo" };
const LIGHTS: Array<{ key: Light; label: string; dot: string }> = [
  { key: "overdue", label: "Vencidos", dot: "bg-danger" },
  { key: "soon", label: "Toca pronto", dot: "bg-warning" },
  { key: "ok", label: "Al día", dot: "bg-success" },
];
/** «Cada cuánto» en palabras; por dentro son días. 0 = no lleva. */
const EVERY = [{ value: 0, label: "No lleva" }, { value: 30, label: "Cada mes" }, { value: 90, label: "Cada 3 meses" }, { value: 180, label: "Cada 6 meses" }, { value: 365, label: "Cada año" }, { value: 730, label: "Cada 2 años" }];
const everyOptions = (now: number) => (EVERY.some((o) => o.value === now) ? EVERY : [...EVERY, { value: now, label: `Cada ${now} días` }]);

const day = (iso: string, timeZone = "UTC") => new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "long", year: "numeric", timeZone }).format(new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso));
const order = (i: Item) => (i.maintenanceState ? LIGHTS.findIndex((l) => l.key === i.maintenanceState) : 3);

async function upload(url: string, file: File): Promise<string | null> {
  const body = new FormData();
  body.append("file", file);
  const res = await fetch(url, { method: "POST", body }).catch(() => null);
  const json = (await res?.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  return res?.ok && json?.ok ? null : (json?.error ?? "No se pudo subir el archivo.");
}

/** Gestión › Equipos y mantención: qué máquinas hay, cuándo le toca revisión a cada una y qué tratamiento las ocupa. */
export default function EquipmentSettings() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [needs, setNeeds] = useState<Need[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [only, setOnly] = useState<Light | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    const [r, t] = await Promise.all([request<{ items: Item[]; canEdit: boolean }>("/api/resources"), request<{ items: Need[] }>("/api/resources/treatments")]);
    if (!r.ok) return setError(r.error);
    setItems(r.data.items);
    setCanEdit(r.data.canEdit === true);
    if (t.ok) setNeeds(t.data.items);
  }, []);
  useEffect(() => void load(), [load]);

  if (!items) return <SettingPage title="Equipos y mantención" lead="Tus máquinas y salas, y cuándo le toca revisión a cada una." back={null}><SettingWait error={error} onRetry={() => void load()} shape="list" /></SettingPage>;

  // Los boxes se manejan en su página; aquí salen si llevan revisión o están fuera de uso.
  const watched = (i: Item) => i.kind !== "BOX" || i.maintenanceState !== null || i.status === "MAINTENANCE";
  const main = items.filter(watched).sort((a, b) => order(a) - order(b) || (a.nextMaintenance ?? "9").localeCompare(b.nextMaintenance ?? "9") || a.name.localeCompare(b.name, "es"));
  const boxes = items.filter((i) => !watched(i));
  const count = (l: Light) => main.filter((i) => i.maintenanceState === l).length;
  const shown = only ? main.filter((i) => i.maintenanceState === only) : main;
  const row = (i: Item) => <EquipmentRow key={i.id} item={i} canEdit={canEdit} open={open === i.id} onToggle={() => setOpen(open === i.id ? null : i.id)} onChanged={load} />;

  return (
    <SettingPage title="Equipos y mantención" lead="Tus máquinas y salas, y cuándo le toca revisión a cada una." back={null} actions={canEdit && !adding && main.length ? <Button icon={Plus} onClick={() => setAdding(true)}>Agregar equipo o sala</Button> : null}>
      {canEdit ? null : <Banner tone="warning">Puedes mirar, pero los cambios los hace administración.</Banner>}
      {canEdit && (adding || !main.length) ? <AddEquipment first={!main.length} onClose={() => setAdding(false)} onAdded={async (id) => { setAdding(false); await load(); setOpen(id); }} /> : null}
      {main.length ? (
        <SettingCard>
          {main.some((i) => i.maintenanceState) ? (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por revisión">
              <Chip label="Todos" count={main.length} selected={!only} onClick={() => setOnly(null)} />
              {LIGHTS.map((l) => <Chip key={l.key} label={l.label} count={count(l.key)} selected={only === l.key} onClick={() => setOnly(only === l.key ? null : l.key)} />)}
            </div>
          ) : null}
          {shown.length ? <ItemList label="Equipos y salas">{shown.map(row)}</ItemList> : <p className="text-[15px] text-ink-2">Ninguno por ahora.</p>}
        </SettingCard>
      ) : null}
      {main.some((i) => i.kind !== "BOX") ? <NeedsCard needs={needs} items={items.filter((i) => i.kind !== "BOX")} canEdit={canEdit} onChanged={load} /> : null}
      {boxes.length ? (
        <Fold title={`Programar la revisión de un box (${boxes.length})`}>
          <ItemList label="Boxes">{boxes.map(row)}</ItemList>
        </Fold>
      ) : null}
    </SettingPage>
  );
}

function AddEquipment({ first, onClose, onAdded }: { first: boolean; onClose: () => void; onAdded: (id: string) => Promise<void> }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"EQUIPMENT" | "ROOM">("EQUIPMENT");
  const [every, setEvery] = useState(0);
  const [busy, setBusy] = useState(false);
  async function add() {
    if (!name.trim()) return toast({ message: "Escribe el nombre.", tone: "error" });
    setBusy(true);
    const res = await request<{ item: { id: string } }>("/api/resources", "POST", { name: name.trim(), kind });
    if (!res.ok) {
      setBusy(false);
      return toast({ message: res.error, tone: "error" });
    }
    const extra = every ? await request(`/api/resources/${res.data.item.id}`, "PATCH", { maintenanceEveryDays: every }) : null;
    setBusy(false);
    toast(extra && !extra.ok ? { message: `Quedó agregado, pero sin su revisión: ${extra.error}`, tone: "error" } : { message: `${name.trim()} quedó agregado.`, tone: "success" });
    await onAdded(res.data.item.id);
  }
  return (
    <SettingCard title={first ? "Agrega tu primer equipo" : "Agregar equipo o sala"} hint={first ? "Te avisamos antes de cada revisión y evitamos que dos citas lo ocupen a la vez." : undefined}>
      <Choice label="¿Qué es?" value={kind} options={[{ value: "EQUIPMENT", label: "Un equipo" }, { value: "ROOM", label: "Una sala" }]} onChange={setKind} />
      <Field label="Nombre" className="max-w-[460px]"><Input value={name} autoFocus={!first} maxLength={80} placeholder={kind === "ROOM" ? "Sala de procedimientos" : "Láser CO2"} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void add()} /></Field>
      <Choice label="¿Cada cuánto se revisa?" value={every} options={EVERY} onChange={setEvery} />
      <div className="flex flex-wrap gap-2">
        <Button loading={busy} onClick={() => void add()}>Agregar</Button>
        {first ? null : <Button variant="ghost" onClick={onClose}>Cancelar</Button>}
      </div>
    </SettingCard>
  );
}

function EquipmentRow({ item, canEdit, open, onToggle, onChanged }: { item: Item; canEdit: boolean; open: boolean; onToggle: () => void; onChanged: () => Promise<unknown> }) {
  const light = LIGHTS.find((l) => l.key === item.maintenanceState);
  const off = item.status === "MAINTENANCE";
  const detail = [KIND[item.kind], item.units > 1 ? `${item.units} iguales` : null, item.nextMaintenance ? `${item.maintenanceState === "overdue" ? "tocaba" : "revisión"} el ${day(item.nextMaintenance)}` : null].filter(Boolean).join(" · ");
  return (
    <ItemRow
      lead={<span aria-hidden className={cn("h-3 w-3 shrink-0 rounded-full", off ? "bg-slate-400" : (light?.dot ?? "bg-slate-200"))} />}
      title={item.name}
      detail={detail}
      open={open}
      onToggle={onToggle}
      muted={off}
      badge={off ? <Badge tone="neutral">Fuera de uso</Badge> : item.maintenanceState === "overdue" ? <Badge tone="danger">Vencido</Badge> : item.maintenanceState === "soon" ? <Badge tone="warning">Toca pronto</Badge> : null}
    >
      <EquipmentDetail item={item} canEdit={canEdit} onChanged={onChanged} />
    </ItemRow>
  );
}

function EquipmentDetail({ item, canEdit, onChanged }: { item: Item; canEdit: boolean; onChanged: () => Promise<unknown> }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState(0);
  const url = `/api/resources/${item.id}`;

  const load = useCallback(async () => {
    setError(null);
    const res = await request<Detail>(`${url}/mantenciones`);
    if (res.ok) setData(res.data);
    else setError(res.error);
  }, [url]);
  useEffect(() => void load(), [load]);
  const reload = () => Promise.all([load(), onChanged()]);

  async function patch(body: Record<string, unknown>, done?: string) {
    const res = await request(url, "PATCH", body);
    if (!res.ok) toast({ message: res.error, tone: "error" });
    else {
      if (done) toast({ message: done, tone: "success" });
      await reload();
    }
    return res.ok;
  }
  async function sendFile(to: string, file: File, done: string) {
    setBusy(true);
    const bad = await upload(to, file);
    setBusy(false);
    toast(bad ? { message: bad, tone: "error" } : { message: done, tone: "success" });
    if (bad) return;
    setPhoto((n) => n + 1);
    await load();
  }
  async function remove() {
    if (!(await confirm({ title: `¿Quitar «${item.name}»?`, message: item.treatments ? `Deja de pedirse en ${item.treatments === 1 ? "1 tratamiento" : `${item.treatments} tratamientos`}.` : "Ya no se podrá reservar.", confirmLabel: "Quitar", tone: "danger" }))) return;
    const res = await request(url, "DELETE");
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    toast({ message: `${item.name} se quitó.`, tone: "success" });
    await onChanged();
  }

  if (!data) return <SettingWait error={error} onRetry={() => void load()} />;
  const { resource: r } = data;
  const every = r.maintenanceEveryDays ?? 0;
  return (
    <>
      {canEdit ? (
        recording ? (
          <RecordForm url={url} onClose={() => setRecording(false)} onDone={async () => { setRecording(false); await reload(); }} />
        ) : (
          <Button variant={item.maintenanceState === "overdue" || item.maintenanceState === "soon" ? "primary" : "secondary"} icon={CheckCircle2} className="self-start" onClick={() => setRecording(true)}>Ya se hizo la revisión</Button>
        )
      ) : null}
      <Choice label="¿Cada cuánto se revisa?" hint={every ? undefined : "Elige una y te avisamos antes de que toque."} disabled={!canEdit} value={every} options={everyOptions(every)} onChange={(v) => void patch({ maintenanceEveryDays: v || null }, "Guardado.")} />
      {item.kind === "BOX" ? null : (
        <Field label="¿Cuántos tienes iguales?" hint="Es la cantidad de citas que lo pueden ocupar a la vez." className="max-w-[320px]">
          <Select value={String(item.units)} disabled={!canEdit} searchable={false} ariaLabel="Cuántos iguales" options={Array.from({ length: Math.max(20, item.units) }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} onChange={(v) => void patch({ units: Number(v) }, "Guardado.")} />
        </Field>
      )}
      <ToggleRow title="Fuera de uso" hint="Mientras tanto, nadie lo puede reservar." disabled={!canEdit} checked={item.status === "MAINTENANCE"} onChange={(v) => void patch({ status: v ? "MAINTENANCE" : "ACTIVE" }, v ? `${item.name} no se puede reservar por ahora.` : `${item.name} se puede reservar otra vez.`)} />
      <details>
        <summary className="cursor-pointer text-[14.5px] font-semibold text-accent-strong">Foto, marca y número de serie</summary>
        <div className="mt-4 flex flex-col gap-4">
          {r.hasPhoto || canEdit ? (
            <div className="flex flex-wrap items-center gap-4">
              {/* Foto privada, servida con la sesión: no pasa por el optimizador de imágenes. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {r.hasPhoto ? <img src={`${url}/foto?v=${photo}`} alt={`Foto de ${item.name}`} className="h-28 w-40 rounded-2xl border border-slate-200 object-cover" /> : null}
              {canEdit ? <FileButton label={r.hasPhoto ? "Cambiar foto" : "Agregar foto"} accept="image/jpeg,image/png,image/webp" busy={busy} onFile={(f) => void sendFile(`${url}/foto`, f, "Foto guardada.")} /> : null}
            </div>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Marca"><AutoInput emptyOk disabled={!canEdit} value={r.brand ?? ""} maxLength={80} onSave={(v) => patch({ brand: v || null })} /></Field>
            <Field label="Modelo"><AutoInput emptyOk disabled={!canEdit} value={r.model ?? ""} maxLength={80} onSave={(v) => patch({ model: v || null })} /></Field>
            <Field label="Número de serie"><AutoInput emptyOk disabled={!canEdit} value={r.serialNumber ?? ""} maxLength={80} onSave={(v) => patch({ serialNumber: v || null })} /></Field>
          </div>
          {r.box ? <p className="text-[14.5px] text-ink-2">Está en {r.box}.</p> : null}
        </div>
      </details>
      {data.history.length ? (
        <details>
          <summary className="cursor-pointer text-[14.5px] font-semibold text-accent-strong">Lo que se le ha hecho ({data.history.length})</summary>
          <ul className="mt-3 flex flex-col gap-3">
            {data.history.map((h) => (
              <li key={h.id} className="text-[15px] text-ink">
                <span className="font-semibold">{day(h.performedAt, "America/Santiago")}</span> · {maintenanceKindLabel(h.kind)}{h.cost != null ? ` · ${formatCLP(h.cost)}` : ""}
                {h.provider || h.notes ? <span className="block text-[14px] text-ink-2">{[h.provider, h.notes].filter(Boolean).join(" · ")}</span> : null}
                {h.hasCertificate ? <a href={`${url}/mantenciones/${h.id}/certificado`} target="_blank" rel="noopener noreferrer" className="text-[14px] font-semibold text-accent-strong hover:underline">Ver certificado</a> : canEdit ? <FileButton label="Agregar certificado" accept="application/pdf,image/jpeg,image/png,image/webp" busy={busy} onFile={(f) => void sendFile(`${url}/mantenciones/${h.id}/certificado`, f, "Certificado guardado.")} /> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {canEdit && item.kind !== "BOX" ? <Button size="sm" variant="ghost" icon={Trash2} className="self-start !text-danger" onClick={() => void remove()}>Quitar {item.kind === "ROOM" ? "esta sala" : "este equipo"}</Button> : null}
    </>
  );
}

/** Lo mínimo es la fecha: hoy ya viene puesta. */
function RecordForm({ url, onClose, onDone }: { url: string; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const today = chileDateString(new Date());
  const [rec, setRec] = useState({ date: today, kind: "PREVENTIVA", provider: "", cost: "", notes: "" });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    const res = await request<{ item: { id: string } }>(`${url}/mantenciones`, "POST", { date: rec.date, kind: rec.kind, provider: rec.provider || null, cost: rec.cost ? Number(rec.cost) : null, notes: rec.notes || null });
    // Ya quedó anotada: si el certificado falla, se dice y se puede subir después.
    const bad = res.ok && file ? await upload(`${url}/mantenciones/${res.data.item.id}/certificado`, file) : null;
    setBusy(false);
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    toast(bad ? { message: `Quedó anotada, pero falta el certificado: ${bad}`, tone: "error" } : { message: rec.kind === "CORRECTIVA" ? "Reparación anotada." : "Listo. La próxima fecha se calculó sola.", tone: "success" });
    await onDone();
  }
  return (
    <div className="zs-inset flex flex-col gap-4 rounded-2xl p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="¿Cuándo?"><DateField value={rec.date} max={today} allowClear={false} onChange={(date) => setRec({ ...rec, date: date || today })} /></Field>
        <Field label="¿Quién la hizo? (opcional)"><Input value={rec.provider} maxLength={120} placeholder="Empresa o técnico" onChange={(e) => setRec({ ...rec, provider: e.target.value })} /></Field>
      </div>
      <Choice label="¿Qué fue?" hint={rec.kind === "CORRECTIVA" ? "Una reparación no mueve la fecha de la próxima revisión." : undefined} value={rec.kind} options={MAINTENANCE_KINDS.map((k) => ({ value: k.key as string, label: k.label }))} onChange={(kind) => setRec({ ...rec, kind })} />
      <details>
        <summary className="cursor-pointer text-[14.5px] font-semibold text-accent-strong">Agregar costo, certificado o notas</summary>
        <div className="mt-4 flex flex-col gap-4">
          <Field label="¿Cuánto costó?" className="max-w-[220px]"><Input value={rec.cost ? formatCLP(Number(rec.cost)) : ""} inputMode="numeric" placeholder="$0" onChange={(e) => setRec({ ...rec, cost: e.target.value.replace(/\D/g, "").slice(0, 9) })} /></Field>
          <Field label="Notas"><Textarea value={rec.notes} maxLength={1000} rows={2} onChange={(e) => setRec({ ...rec, notes: e.target.value })} /></Field>
          <FileButton label={file ? file.name : "Adjuntar certificado (PDF o foto)"} accept="application/pdf,image/jpeg,image/png,image/webp" busy={false} onFile={setFile} />
        </div>
      </details>
      <div className="flex flex-wrap gap-2">
        <Button loading={busy} onClick={() => void save()}>Guardar</Button>
        <Button variant="ghost" onClick={onClose}>Cancelar</Button>
      </div>
    </div>
  );
}

function FileButton({ label, accept, busy, onFile }: { label: string; accept: string; busy: boolean; onFile: (f: File) => void }) {
  return (
    <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-[14.5px] font-semibold text-accent-strong focus-within:underline hover:underline">
      <Paperclip className="h-4 w-4" aria-hidden />
      {busy ? "Subiendo…" : label}
      <input
        type="file"
        accept={accept}
        disabled={busy}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onFile(f);
        }}
      />
    </label>
  );
}

/** Solo los tratamientos que ocupan algo. Cada cambio se guarda al tiro. */
function NeedsCard({ needs, items, canEdit, onChanged }: { needs: Need[]; items: Item[]; canEdit: boolean; onChanged: () => Promise<unknown> }) {
  const [open, setOpen] = useState<string | null>(null);
  const shown = needs.filter((t) => t.requirements.length || t.id === open);
  const rest = needs.filter((t) => !t.requirements.length && t.id !== open);
  const phrase = (t: Need) => t.requirements.map((r) => r.options.map((o) => o.name).join(" o ")).join(" y ") || "Elige qué ocupa";
  return (
    <SettingCard title="¿Qué tratamiento ocupa qué?" hint="Al agendarlo, la cita reserva sola el equipo o la sala, y avisa si ya está ocupado.">
      {shown.length ? (
        <ItemList label="Tratamientos que ocupan equipos">
          {shown.map((t) => (
            <ItemRow key={t.id} title={t.name} detail={phrase(t)} open={open === t.id} onToggle={() => setOpen(open === t.id ? null : t.id)}>
              <NeedEditor need={t} items={items} canEdit={canEdit} onChanged={onChanged} />
            </ItemRow>
          ))}
        </ItemList>
      ) : null}
      {canEdit && rest.length ? <Select wrapperClassName="max-w-[380px]" value="" searchable ariaLabel="Agregar un tratamiento" placeholder={shown.length ? "Agregar otro tratamiento" : "Elegir un tratamiento"} options={rest.map((t) => ({ value: t.id, label: t.name }))} onChange={(id) => id && setOpen(id)} /> : null}
    </SettingCard>
  );
}

function NeedEditor({ need, items, canEdit, onChanged }: { need: Need; items: Item[]; canEdit: boolean; onChanged: () => Promise<unknown> }) {
  const toast = useToast();
  const [rows, setRows] = useState<string[][]>(need.requirements.map((r) => r.options.map((o) => o.resourceId)));
  const taken = rows.flat();
  const free = items.filter((i) => !taken.includes(i.id)).map((i) => ({ value: i.id, label: i.name }));
  const name = (id: string) => items.find((i) => i.id === id)?.name ?? "Ya no está";

  async function change(next: string[][]) {
    const clean = next.filter((r) => r.length);
    const before = rows;
    setRows(clean);
    const res = await request("/api/resources/treatments", "PUT", { treatmentId: need.id, requirements: clean });
    if (!res.ok) {
      setRows(before);
      return toast({ message: res.error, tone: "error" });
    }
    toast({ message: "Guardado.", tone: "success" });
    await onChanged();
  }
  return (
    <div className="flex flex-col gap-3">
      {rows.map((row, i) => (
        <div key={row[0]} className="zs-inset flex flex-wrap items-center gap-2 rounded-2xl p-3">
          <span className="text-[14.5px] text-ink-2">{i ? "Y también" : "Ocupa"}</span>
          {row.map((id, k) => (
            <span key={id} className="flex items-center gap-2">
              {k ? <span className="text-[14.5px] text-ink-2">o</span> : null}
              <span className="inline-flex min-h-10 items-center gap-1 rounded-full border border-accent/50 bg-accent-soft pl-4 pr-1.5 text-[14.5px] font-medium text-accent-strong">
                {name(id)}
                {canEdit ? <button type="button" aria-label={`Quitar ${name(id)}`} onClick={() => void change(rows.map((r, j) => (j === i ? r.filter((x) => x !== id) : r)))} className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/70"><X className="h-4 w-4" aria-hidden /></button> : <span className="w-2" />}
              </span>
            </span>
          ))}
          {canEdit && free.length ? <Select wrapperClassName="w-[230px]" value="" ariaLabel={`Otra opción si ${name(row[0])} está ocupado`} placeholder="Si está ocupado, sirve…" options={free} onChange={(id) => id && void change(rows.map((r, j) => (j === i ? [...r, id] : r)))} /> : null}
        </div>
      ))}
      {canEdit && free.length ? <Select wrapperClassName="max-w-[300px]" value="" ariaLabel={rows.length ? "También ocupa" : "Qué ocupa"} placeholder={rows.length ? "También ocupa…" : "Elegir equipo o sala"} options={free} onChange={(id) => id && void change([...rows, [id]])} /> : null}
    </div>
  );
}
