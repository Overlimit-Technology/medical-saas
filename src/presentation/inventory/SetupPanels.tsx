"use client";

import { useEffect, useState } from "react";
import { Button, Field, Select, SidePanel, cn, useToast } from "@/presentation/ui";
import { Loading, Notice } from "@/presentation/ui/zs";
import { STARTER_LISTS } from "@/lib/inventory/monthly";
import { messageOf, send } from "./api";

/** Para partir: se marca lo que la clínica usa y queda creado, sin escribir producto por producto. */
export function StarterPanel({ open, existing, onClose, onDone }: { open: boolean; existing: string[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [marked, setMarked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const have = new Set(existing.map((n) => n.toLowerCase()));
  useEffect(() => {
    if (open) setMarked([]);
  }, [open]);
  const toggle = (n: string) => setMarked((m) => (m.includes(n) ? m.filter((x) => x !== n) : [...m, n]));
  const save = async () => {
    setBusy(true);
    try {
      const items = STARTER_LISTS.flatMap((l) => l.items).filter((i) => marked.includes(i.name));
      const r = await send("/api/inventario/iniciar", "POST", { items });
      toast({ tone: "success", message: `${r.created === 1 ? "Agregamos 1 insumo" : `Agregamos ${r.created} insumos`}. Ahora cuenta cuánto hay de cada uno.` });
      onDone();
    } catch (e) {
      toast({ tone: "error", message: messageOf(e, "No se pudo crear la lista.") });
    } finally {
      setBusy(false);
    }
  };
  return (
    <SidePanel open={open} onClose={onClose} title="¿Qué usan en la clínica?" description="Marca lo que quieras llevar. Después puedes agregar otros o cambiar los nombres." footer={<Button className="w-full" loading={busy} disabled={!marked.length} onClick={() => void save()}>{marked.length ? `Agregar ${marked.length}` : "Marca al menos uno"}</Button>}>
      <div className="flex flex-col gap-5">
        {STARTER_LISTS.map((l) => {
          const free = l.items.filter((i) => !have.has(i.name.toLowerCase()));
          if (!free.length) return null;
          const all = free.every((i) => marked.includes(i.name));
          return (
            <section key={l.key}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-ink">{l.label}</h3>
                <button type="button" className="text-sm font-semibold text-accent-strong hover:underline" onClick={() => setMarked((m) => (all ? m.filter((n) => !free.some((i) => i.name === n)) : Array.from(new Set([...m, ...free.map((i) => i.name)]))))}>{all ? "Desmarcar" : "Marcar todos"}</button>
              </div>
              <div className="flex flex-wrap gap-2">
                {free.map((i) => (
                  <button key={i.name} type="button" aria-pressed={marked.includes(i.name)} onClick={() => toggle(i.name)} className={cn("rounded-full border px-3 py-2 text-sm transition", marked.includes(i.name) ? "border-accent bg-accent-soft font-medium text-ink" : "border-line text-ink-2 hover:text-ink")}>{i.name}</button>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </SidePanel>
  );
}

/** Quién recibe los avisos y qué día del mes toca contar. */
export function InventorySettings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<{ ownerId: string | null; day: number; people: { id: string; name: string }[]; canEdit: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setData(null);
    setError(null);
    fetch("/api/inventario/ajustes", { cache: "no-store" }).then((r) => r.json()).then((j) => (j?.ok ? setData(j) : setError(j?.error ?? "No se pudieron cargar los ajustes."))).catch(() => setError("No se pudieron cargar los ajustes."));
  }, [open]);
  const save = async () => {
    if (!data) return;
    setBusy(true);
    try {
      await send("/api/inventario/ajustes", "PUT", { ownerId: data.ownerId, day: data.day });
      toast({ tone: "success", message: "Guardado." });
      onClose();
    } catch (e) {
      toast({ tone: "error", message: messageOf(e, "No se pudo guardar.") });
    } finally {
      setBusy(false);
    }
  };
  return (
    <SidePanel open={open} onClose={onClose} title="Quién se encarga" footer={data?.canEdit ? <Button className="w-full" loading={busy} onClick={() => void save()}>Guardar</Button> : undefined}>
      {error ? <Notice tone="err">{error}</Notice> : !data ? <Loading /> : (
        <fieldset disabled={!data.canEdit} className="flex flex-col gap-4">
          {!data.canEdit ? <Notice>Esto lo define Administración.</Notice> : null}
          <Field label="Persona encargada" hint="Recibe la tarea de contar y los avisos cuando algo se acaba. Si en 3 días no se resuelve, le avisamos también a Administración.">
            <Select value={data.ownerId ?? ""} disabled={!data.canEdit} onChange={(v) => setData({ ...data, ownerId: v || null })} options={[{ value: "", label: "Administración" }, ...data.people.map((p) => ({ value: p.id, label: p.name }))]} />
          </Field>
          <Field label="Día del mes para contar">
            <Select value={String(data.day)} disabled={!data.canEdit} onChange={(v) => setData({ ...data, day: Number(v) })} options={Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: `El ${i + 1} de cada mes` }))} />
          </Field>
          <p className="text-sm text-ink-2">Solo aparece quien tiene el permiso «Inventario». Se da en Equipo.</p>
        </fieldset>
      )}
    </SidePanel>
  );
}
