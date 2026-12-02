"use client";

/**
 * Plantillas de seguimiento (Seedly "Task templates"): un conjunto de tareas que se crea de una vez,
 * con sus días contados desde una fecha. Trae tres de Zensya; la sede puede guardar las suyas.
 */
import { DateField } from "@/presentation/ui/DateField";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { Layers, Plus, Trash2, X } from "lucide-react";
import { Button, Field, Input, Select, SidePanel, useConfirm, useToast } from "@/presentation/ui";
import { TASK_TYPES, type TaskTypeKey } from "@/lib/tasks/catalog";
import { chileDay } from "@/lib/tasks/dates";
import { api, TYPE_ICON, type TeamMember } from "@/presentation/tareas/shared";

type Item = { title: string; type: TaskTypeKey; offsetDays: number; priority: "LOW" | "NORMAL" | "HIGH" };
type Template = { id: string; name: string; description: string; items: Item[]; builtin: boolean; canDelete: boolean };

const dayLabel = (n: number) => (n === 0 ? "Día 0 (el mismo día)" : n === 1 ? "Al día siguiente" : `Día ${n}`);

export default function TemplatesPanel({ open, team, onClose, onApplied }: { open: boolean; team: TeamMember[]; onClose: () => void; onApplied: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState<Template[] | null>(null);
  const [applying, setApplying] = useState<string | null>(null);
  const [startDate, setStartDate] = useState(() => chileDay(new Date()));
  const [assignee, setAssignee] = useState("");
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api<{ items: Template[] }>("/api/tareas/plantillas");
      setItems(res.items);
    } catch {
      setItems([]);
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const apply = async (tpl: Template) => {
    setBusy(true);
    try {
      const res = await api<{ items: unknown[] }>(`/api/tareas/plantillas/${encodeURIComponent(tpl.id)}/aplicar`, { method: "POST", json: { startDate, assignedToUserId: assignee || null } });
      toast({ tone: "success", message: `«${tpl.name}»: ${res.items.length} ${res.items.length === 1 ? "tarea creada" : "tareas creadas"}.` });
      setApplying(null);
      onApplied();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo aplicar." });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (tpl: Template) => {
    if (!(await confirm({ title: `¿Borrar la plantilla «${tpl.name}»?`, message: "Las tareas que ya creó no se borran.", confirmLabel: "Borrar", tone: "danger" }))) return;
    try {
      await api(`/api/tareas/plantillas/${encodeURIComponent(tpl.id)}`, { method: "DELETE" });
      setItems((x) => x?.filter((t) => t.id !== tpl.id) ?? x);
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo borrar." });
    }
  };

  return (
    <SidePanel open={open} onClose={onClose} width={520} title="Plantillas de seguimiento" description="Crea de una vez las tareas de un seguimiento típico, con sus días contados desde una fecha.">
      {creating ? (
        <NewTemplate
          onCancel={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            void load();
          }}
        />
      ) : (
        <div className="flex flex-col gap-3">
          <Button variant="secondary" icon={Plus} onClick={() => setCreating(true)} className="self-start">
            Nueva plantilla
          </Button>
          {items === null ? <p className="text-sm text-ink-3">Cargando…</p> : null}
          {items?.map((tpl, k) => (
            <article key={tpl.id} className="zs-pop-item rounded-2xl border border-line bg-surface px-4 py-3" style={{ "--k": k } as CSSProperties}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
                    <Layers className="h-4 w-4 shrink-0 text-accent-strong" aria-hidden />
                    {tpl.name}
                    {tpl.builtin ? <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10.5px] font-semibold text-ink-3">De Zensya</span> : null}
                  </h3>
                  {tpl.description ? <p className="mt-0.5 text-[13px] text-ink-2">{tpl.description}</p> : null}
                </div>
                {tpl.canDelete ? (
                  <button type="button" onClick={() => void remove(tpl)} aria-label={`Borrar la plantilla ${tpl.name}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-ink-3 hover:bg-danger-soft hover:text-danger">
                    <Trash2 className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
              <ol className="mt-2 flex flex-col gap-1">
                {tpl.items.map((it, i) => {
                  const Icon = TYPE_ICON[it.type] ?? TYPE_ICON.OTHER;
                  return (
                    <li key={i} className="flex items-center gap-2 text-[13px] text-ink-2">
                      <Icon className="h-3.5 w-3.5 shrink-0 text-ink-3" aria-hidden />
                      <span className="w-[120px] shrink-0 text-ink-3">{dayLabel(it.offsetDays)}</span>
                      <span className="min-w-0 truncate text-ink">{it.title}</span>
                    </li>
                  );
                })}
              </ol>
              {applying === tpl.id ? (
                <div className="zs-in mt-3 grid gap-3 rounded-xl bg-surface-2 p-3 sm:grid-cols-2">
                  <Field label="Desde">
                    <DateField value={startDate} onChange={setStartDate} allowClear={false} />
                  </Field>
                  <Field label="Para quién">
                    <Select value={assignee} onChange={setAssignee} options={[{ value: "", label: "Todo el equipo" }, ...team.map((m) => ({ value: m.id, label: m.name }))]} ariaLabel="Para quién" />
                  </Field>
                  <div className="flex justify-end gap-2 sm:col-span-2">
                    <Button variant="ghost" onClick={() => setApplying(null)}>Cancelar</Button>
                    <Button loading={busy} onClick={() => void apply(tpl)}>
                      Crear {tpl.items.length} {tpl.items.length === 1 ? "tarea" : "tareas"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="mt-2 flex justify-end">
                  <Button size="sm" variant="secondary" onClick={() => setApplying(tpl.id)}>
                    Aplicar
                  </Button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </SidePanel>
  );
}

function NewTemplate({ onCancel, onCreated }: { onCancel: () => void; onCreated: () => void }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [rows, setRows] = useState<Item[]>([{ title: "", type: "CALL", offsetDays: 0, priority: "NORMAL" }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const typeOptions = (Object.keys(TASK_TYPES) as TaskTypeKey[]).map((k) => ({ value: k, label: TASK_TYPES[k].label }));
  const set = (i: number, patch: Partial<Item>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const save = async () => {
    const items = rows.filter((r) => r.title.trim()).map((r) => ({ ...r, title: r.title.trim() }));
    if (!name.trim()) return setError("Ponle un nombre a la plantilla.");
    if (!items.length) return setError("Agrega al menos una tarea.");
    setBusy(true);
    setError(null);
    try {
      await api("/api/tareas/plantillas", { method: "POST", json: { name: name.trim(), description: description.trim(), items } });
      toast({ tone: "success", message: "Plantilla guardada." });
      onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Field label="Nombre" required>
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Ej.: Seguimiento de presupuesto de implantes" autoFocus />
      </Field>
      <Field label="Para qué sirve" optional>
        <Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} placeholder="Una línea para que el equipo sepa cuándo usarla" />
      </Field>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-ink">Tareas</p>
        {rows.map((r, i) => (
          <div key={i} className="zs-pop-item grid grid-cols-[1fr_130px_80px_32px] items-center gap-2">
            <Input value={r.title} onChange={(e) => set(i, { title: e.target.value })} maxLength={200} placeholder="Qué hay que hacer" aria-label={`Tarea ${i + 1}`} />
            <Select value={r.type} onChange={(v) => set(i, { type: v as TaskTypeKey })} options={typeOptions} ariaLabel={`Tipo de la tarea ${i + 1}`} />
            <Input type="number" min={0} max={365} value={String(r.offsetDays)} onChange={(e) => set(i, { offsetDays: Math.max(0, Math.min(365, Number(e.target.value) || 0)) })} aria-label={`Día de la tarea ${i + 1}`} />
            <button type="button" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} disabled={rows.length === 1} aria-label={`Quitar la tarea ${i + 1}`} className="grid h-8 w-8 place-items-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink disabled:opacity-30">
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
        <p className="text-xs text-ink-3">El número es el día, contado desde la fecha en que se aplica (0 = ese mismo día).</p>
        <Button size="sm" variant="ghost" icon={Plus} className="self-start" onClick={() => setRows((x) => [...x, { title: "", type: "MESSAGE", offsetDays: (x[x.length - 1]?.offsetDays ?? 0) + 2, priority: "NORMAL" }])} disabled={rows.length >= 20}>
          Agregar tarea
        </Button>
      </div>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>Volver</Button>
        <Button loading={busy} onClick={() => void save()}>Guardar plantilla</Button>
      </div>
    </div>
  );
}
