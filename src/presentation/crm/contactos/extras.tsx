"use client";

/**
 * Contactos, lo que se sumó en D-181: campos personalizados (definirlos y llenarlos), la pestaña
 * «Vinculados» del detalle, la papelera de interesados archivados y el selector de columnas.
 */
import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { ArrowDown, ArrowUp, CalendarDays, Check, Columns3, ListTodo, Mail, Plus, RotateCcw, Trash2, Workflow, X, CalendarHeart } from "lucide-react";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { SidePanel } from "@/presentation/ui";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import { crmInput, Field, Switch } from "../ui";

export type FieldDef = { id?: string; key: string; label: string; type: "text" | "number" | "date" | "select"; options: string[] };
const TYPE_LABEL: Record<FieldDef["type"], string> = { text: "Texto", number: "Número", date: "Fecha", select: "Opciones" };

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const j = (await res.json().catch(() => null)) as ({ ok?: boolean; error?: string } & T) | null;
  if (!res.ok || !j?.ok) throw new Error(j?.error || "No se pudo completar.");
  return j;
}

// ─── Definir campos ──────────────────────────────────────────────────────────
export function FieldsManager({ open, defs, onClose, onSaved, inline = false }: { open: boolean; defs: FieldDef[]; onClose: () => void; onSaved: (d: FieldDef[]) => void; /** En Configuración: dentro de la página, sin panel lateral. */ inline?: boolean }) {
  const toast = useToast();
  const [items, setItems] = useState<Array<FieldDef & { optionsText: string }>>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setItems(defs.map((d) => ({ ...d, optionsText: d.options.join(", ") })));
  }, [open, defs]);
  const set = (i: number, patch: Partial<FieldDef & { optionsText: string }>) => setItems((cur) => cur.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  async function save() {
    setBusy(true);
    try {
      const j = await call<{ items: FieldDef[] }>("/api/crm/contacts/fields", {
        method: "PUT",
        body: JSON.stringify({ defs: items.map((d) => ({ key: d.key || undefined, label: d.label, type: d.type, options: d.optionsText.split(",").map((o) => o.trim()).filter(Boolean) })) }),
      });
      onSaved(j.items);
      toast({ tone: "success", message: "Campos guardados." });
      onClose();
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudieron guardar." });
    } finally {
      setBusy(false);
    }
  }
  const content = (
    <>
      <ul className="flex flex-col gap-2">
        {items.map((d, i) => (
          <li key={i} className="zs-row-in rounded-[14px] border border-slate-200/80 bg-slate-50/60 p-3" style={{ "--k": i } as CSSProperties}>
            <div className="flex items-center gap-2">
              <input className={cn(crmInput, "flex-1")} maxLength={40} value={d.label} placeholder="Nombre del campo" onChange={(e) => set(i, { label: e.target.value })} aria-label="Nombre del campo" />
              <select className={cn(crmInput, "!w-32")} value={d.type} onChange={(e) => set(i, { type: e.target.value as FieldDef["type"] })} aria-label="Tipo">
                {Object.entries(TYPE_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <button type="button" aria-label="Subir" disabled={i === 0} onClick={() => setItems((cur) => { const n = [...cur]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; })} className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-white disabled:opacity-30">
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button type="button" aria-label="Bajar" disabled={i === items.length - 1} onClick={() => setItems((cur) => { const n = [...cur]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; return n; })} className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-white disabled:opacity-30">
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
              <button type="button" aria-label="Quitar campo" onClick={() => setItems((cur) => cur.filter((_, j) => j !== i))} className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-white hover:text-red-600">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
            {d.type === "select" ? <input className={cn(crmInput, "mt-2")} value={d.optionsText} placeholder="Opciones separadas por coma: Fonasa, Isapre, Particular" onChange={(e) => set(i, { optionsText: e.target.value })} aria-label="Opciones" /> : null}
          </li>
        ))}
      </ul>
      {items.length < 30 ? (
        <button type="button" className={btnClass("quiet", "sm", "!h-9 mt-3")} onClick={() => setItems((cur) => [...cur, { key: "", label: "", type: "text", options: [], optionsText: "" }])}>
          <Plus className="h-4 w-4" /> Agregar campo
        </button>
      ) : null}
      <p className="mt-3 text-[12px] leading-relaxed text-slate-500">Si quitas un campo, sus valores guardados no se borran: vuelven a verse si lo agregas otra vez con el mismo nombre.</p>
    </>
  );
  if (inline) {
    return (
      <div>
        {content}
        <div className="mt-3">
          <button type="button" className={btnClass("primary", "sm", "!h-9")} disabled={busy} onClick={() => void save()}>
            {busy ? "Guardando…" : "Guardar campos"}
          </button>
        </div>
      </div>
    );
  }
  return (
    <SidePanel
      open={open}
      onClose={onClose}
      width={520}
      title="Campos personalizados"
      description="Datos propios de tu sede para cada contacto (por ejemplo, previsión o comuna). Nunca datos de salud."
      footer={
        <>
          <button type="button" className={btnClass("ghost", "sm", "!h-9")} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className={btnClass("primary", "sm", "!h-9")} disabled={busy} onClick={() => void save()}>
            {busy ? "Guardando…" : "Guardar campos"}
          </button>
        </>
      }
    >
      {content}
    </SidePanel>
  );
}

// ─── Llenar campos (pestaña del detalle) ─────────────────────────────────────
export function FieldsTab({ contactKey, defs, values, editable, onSaved, onManage }: { contactKey: string; defs: FieldDef[]; values: Record<string, string>; editable: boolean; onSaved: () => void; onManage: () => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState(values);
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(values), [values, contactKey]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(values);
  if (!defs.length)
    return (
      <div className="rounded-[14px] border border-dashed border-slate-300/70 px-4 py-6 text-center text-[13px] text-slate-500">
        Aún no hay campos personalizados.
        <button type="button" className={btnClass("quiet", "sm", "!h-8 mx-auto mt-3")} onClick={onManage}>
          <Plus className="h-4 w-4" /> Crear campos
        </button>
      </div>
    );
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await call("/api/crm/contacts/fields", { method: "POST", body: JSON.stringify({ key: contactKey, values: draft }) });
          toast({ tone: "success", message: "Campos guardados." });
          onSaved();
        } catch (err) {
          toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudieron guardar." });
        } finally {
          setBusy(false);
        }
      }}
    >
      {defs.map((d) => (
        <Field key={d.key} label={d.label}>
          {d.type === "select" ? (
            <select className={crmInput} disabled={!editable} value={draft[d.key] ?? ""} onChange={(e) => setDraft((v) => ({ ...v, [d.key]: e.target.value }))}>
              <option value="">Sin dato</option>
              {d.options.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          ) : (
            <input className={crmInput} disabled={!editable} type={d.type === "date" ? "date" : "text"} inputMode={d.type === "number" ? "decimal" : undefined} maxLength={300} value={draft[d.key] ?? ""} onChange={(e) => setDraft((v) => ({ ...v, [d.key]: e.target.value }))} />
          )}
        </Field>
      ))}
      {editable ? (
        <div className="flex items-center justify-between gap-2">
          <button type="button" className="text-[12.5px] font-medium text-accent-strong hover:underline" onClick={onManage}>
            Editar campos
          </button>
          <button className={btnClass("primary", "sm", "!h-9")} disabled={busy || !dirty}>
            <Check className="h-4 w-4" /> {busy ? "Guardando…" : "Guardar"}
          </button>
        </div>
      ) : null}
    </form>
  );
}

// ─── Vinculados ──────────────────────────────────────────────────────────────
type Linked = {
  tasks: Array<{ id: string; title: string; status: string; dueAt: string | null }>;
  appointments: Array<{ id: string; startAt: string; status: string }>;
  events: Array<{ id: string; title: string; at: string; status: string }>;
  flows: Array<{ id: string; flowId: string; name: string; status: string; at: string }>;
  emails: Array<{ id: string; campaignId: string; name: string; status: string; sentAt: string | null; opened: boolean; clicked: boolean }>;
};
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "2-digit" }) : "—");
const TASK_STATUS: Record<string, string> = { OPEN: "Pendiente", DONE: "Hecha", CANCELLED: "Cancelada", REVIEW: "En revisión" };
const APPT_STATUS: Record<string, string> = { SCHEDULED: "Agendada", CONFIRMED: "Confirmada", COMPLETED: "Atendida", CANCELLED: "Cancelada", NO_SHOW: "No asistió" };
const RUN_STATUS: Record<string, string> = { waiting: "Esperando", running: "En curso", done: "Completado", failed: "Con error", cancelled: "Salió" };

export function LinkedTab({ contactKey }: { contactKey: string }) {
  const [data, setData] = useState<Linked | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    setData(null);
    fetch(`/api/crm/contacts/linked?key=${encodeURIComponent(contactKey)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; item?: Linked; error?: string }) => alive && (j.ok && j.item ? setData(j.item) : setError(j.error || "No se pudo cargar.")))
      .catch(() => alive && setError("No se pudo cargar."));
    return () => {
      alive = false;
    };
  }, [contactKey]);
  if (error) return <p className="text-[13px] text-red-600">{error}</p>;
  if (!data) return <p className="text-[13px] text-slate-400">Cargando…</p>;
  const groups: Array<{ title: string; icon: typeof ListTodo; rows: Array<{ id: string; main: string; sub: string; href?: string }> }> = [
    { title: "Tareas", icon: ListTodo, rows: data.tasks.map((t) => ({ id: t.id, main: t.title, sub: `${TASK_STATUS[t.status] ?? t.status}${t.dueAt ? ` · vence ${day(t.dueAt)}` : ""}`, href: "/tareas" })) },
    { title: "Citas", icon: CalendarDays, rows: data.appointments.map((a) => ({ id: a.id, main: new Date(a.startAt).toLocaleString("es-CL", { dateStyle: "medium", timeStyle: "short" }), sub: APPT_STATUS[a.status] ?? a.status })) },
    { title: "Eventos", icon: CalendarHeart, rows: data.events.map((e) => ({ id: e.id, main: e.title, sub: day(e.at) })) },
    { title: "Automatizaciones", icon: Workflow, rows: data.flows.map((f) => ({ id: f.id, main: f.name, sub: `${RUN_STATUS[f.status] ?? f.status} · ${day(f.at)}`, href: `/crm/automatizaciones/${f.flowId}` })) },
    { title: "Correos de campaña", icon: Mail, rows: data.emails.map((e) => ({ id: e.id, main: e.name, sub: `${day(e.sentAt)}${e.clicked ? " · hizo clic" : e.opened ? " · lo abrió" : ""}`, href: `/crm/campanas/correo/${e.campaignId}` })) },
  ];
  const any = groups.some((g) => g.rows.length);
  if (!any) return <p className="rounded-[14px] border border-dashed border-slate-300/70 px-4 py-6 text-center text-[13px] text-slate-500">Todavía no hay tareas, citas, eventos, flujos ni correos vinculados.</p>;
  return (
    <div className="flex flex-col gap-4">
      {groups
        .filter((g) => g.rows.length)
        .map((g) => (
          <section key={g.title}>
            <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              <g.icon className="h-3.5 w-3.5" /> {g.title} <span className="font-normal text-slate-400">{g.rows.length}</span>
            </p>
            <ul className="flex flex-col gap-1">
              {g.rows.map((r, i) => {
                const body = (
                  <>
                    <span className="block truncate text-[13px] font-medium text-slate-900">{r.main}</span>
                    <span className="block truncate text-[11.5px] text-slate-500">{r.sub}</span>
                  </>
                );
                return (
                  <li key={r.id} className="zs-pop-item" style={{ "--k": i } as CSSProperties}>
                    {r.href ? (
                      <Link href={r.href} className="block rounded-xl border border-slate-200/80 px-3 py-2 transition-colors hover:bg-slate-50">
                        {body}
                      </Link>
                    ) : (
                      <div className="rounded-xl border border-slate-200/80 px-3 py-2">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
    </div>
  );
}

// ─── Papelera ────────────────────────────────────────────────────────────────
type TrashRow = { key: string; name: string; phone: string; email: string; channel: string; at: string };
export function TrashPanel({ open, onClose, onChanged }: { open: boolean; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [rows, setRows] = useState<TrashRow[] | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const load = () =>
    fetch("/api/crm/contacts/trash", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; items?: TrashRow[] }) => setRows(j.ok && j.items ? j.items : []))
      .catch(() => setRows([]));
  useEffect(() => {
    if (open) {
      setRows(null);
      setSel(new Set());
      void load();
    }
  }, [open]);
  async function act(action: "restore" | "purge") {
    const keys = Array.from(sel);
    if (action === "purge" && !(await confirm({ title: `¿Borrar ${keys.length} para siempre?`, message: "Se borran con sus notas, mensajes y actividad. No se puede deshacer.", confirmLabel: "Borrar para siempre", tone: "danger" }))) return;
    setBusy(true);
    try {
      await call("/api/crm/contacts/trash", { method: "POST", body: JSON.stringify({ action, keys }) });
      toast({ tone: "success", message: action === "restore" ? "Restaurados." : "Borrados para siempre." });
      setSel(new Set());
      await load();
      onChanged();
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo completar." });
    } finally {
      setBusy(false);
    }
  }
  return (
    <SidePanel
      open={open}
      onClose={onClose}
      width={560}
      title="Papelera"
      description="Interesados archivados. Restáuralos o bórralos para siempre."
      footer={
        <>
          <button type="button" className={btnClass("danger", "sm", "!h-9")} disabled={!sel.size || busy} onClick={() => void act("purge")}>
            <Trash2 className="h-4 w-4" /> Borrar para siempre
          </button>
          <button type="button" className={btnClass("primary", "sm", "!h-9")} disabled={!sel.size || busy} onClick={() => void act("restore")}>
            <RotateCcw className="h-4 w-4" /> Restaurar {sel.size ? `(${sel.size})` : ""}
          </button>
        </>
      }
    >
      {!rows ? <p className="text-[13px] text-slate-400">Cargando…</p> : null}
      {rows && !rows.length ? <p className="rounded-[14px] border border-dashed border-slate-300/70 px-4 py-8 text-center text-[13px] text-slate-500">La papelera está vacía.</p> : null}
      <ul className="flex flex-col gap-1">
        {rows?.map((r, i) => {
          const on = sel.has(r.key);
          return (
            <li key={r.key} className="zs-row-in" style={{ "--k": Math.min(i, 12) } as CSSProperties}>
              <label className={cn("flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 transition-colors", on ? "border-accent/50 bg-accent-mist/40" : "border-slate-200/80 hover:bg-slate-50")}>
                <input type="checkbox" checked={on} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(r.key)) n.delete(r.key); else n.add(r.key); return n; })} className="h-4 w-4 accent-[rgb(var(--rd-accent-strong))]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-slate-900">{r.name}</span>
                  <span className="block truncate text-[11.5px] text-slate-500">{r.phone || r.email || "Sin datos de contacto"}</span>
                </span>
                <span className="text-[11.5px] text-slate-400">{day(r.at)}</span>
              </label>
            </li>
          );
        })}
      </ul>
    </SidePanel>
  );
}

// ─── Columnas ────────────────────────────────────────────────────────────────
export type ColumnPrefs = { score: boolean; origin: boolean; tags: boolean; email: boolean; created: boolean };
export const DEFAULT_COLUMNS: ColumnPrefs = { score: true, origin: true, tags: true, email: false, created: false };
const COLUMN_LABEL: Record<keyof ColumnPrefs, string> = { score: "Interacción", origin: "Origen y etapa", tags: "Etiquetas", email: "Correo", created: "Llegó" };
const STORE = "zensya.contactos.columnas";

export function useColumnPrefs(): [ColumnPrefs, (p: ColumnPrefs) => void] {
  const [prefs, setPrefs] = useState<ColumnPrefs>(DEFAULT_COLUMNS);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORE);
      if (raw) setPrefs({ ...DEFAULT_COLUMNS, ...(JSON.parse(raw) as Partial<ColumnPrefs>) });
    } catch {
      /* sin almacenamiento: columnas por defecto */
    }
  }, []);
  const save = (p: ColumnPrefs) => {
    setPrefs(p);
    try {
      window.localStorage.setItem(STORE, JSON.stringify(p));
    } catch {
      /* ignorar */
    }
  };
  return [prefs, save];
}

export function ColumnsMenu({ prefs, onChange }: { prefs: ColumnPrefs; onChange: (p: ColumnPrefs) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" className={btnClass("quiet", "sm", "!h-9")} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Columns3 className="h-4 w-4" strokeWidth={1.9} /> Columnas
      </button>
      {open ? (
        <div className="zs-in absolute right-0 top-11 z-40 w-60 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl" onMouseLeave={() => setOpen(false)}>
          <div className="mb-1 flex items-center justify-between px-2 pt-1">
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Columnas</span>
            <button type="button" aria-label="Cerrar" onClick={() => setOpen(false)} className="grid h-6 w-6 place-items-center rounded-md text-slate-400 hover:bg-slate-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {(Object.keys(COLUMN_LABEL) as Array<keyof ColumnPrefs>).map((k) => (
            <label key={k} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-[13px] text-slate-700 hover:bg-slate-50">
              {COLUMN_LABEL[k]}
              <Switch checked={prefs[k]} onChange={(v) => onChange({ ...prefs, [k]: v })} label={`Mostrar ${COLUMN_LABEL[k]}`} />
            </label>
          ))}
          <p className="px-2 pt-1 text-[11px] text-slate-400">Si la pantalla es angosta, algunas se ocultan solas.</p>
        </div>
      ) : null}
    </div>
  );
}
