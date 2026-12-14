"use client";

import { useEffect, useMemo, useState } from "react";
import { Button, Field, Input, SidePanel } from "@/presentation/ui";
import { getContactSubtitle, getDisplayName, type ChatGroup, type Contact } from "./ChatViewModel";

/** F-032 · Crear o editar un grupo del chat: nombre e integrantes (quien edita siempre queda dentro). */
export default function GroupDialog({
  open,
  group,
  contacts,
  onClose,
  onSave,
}: {
  open: boolean;
  group: ChatGroup | null;
  contacts: Contact[];
  onClose: () => void;
  onSave: (input: { id?: string; name: string; memberIds: string[] }) => Promise<string | null>;
}) {
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(group?.name ?? "");
    setPicked(group ? group.memberIds : []);
    setQuery("");
    setError(null);
  }, [open, group]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? contacts.filter((c) => `${getDisplayName(c)} ${c.email}`.toLowerCase().includes(q)) : contacts;
  }, [contacts, query]);

  const chosen = picked.filter((id) => contacts.some((c) => c.id === id)).length;

  const save = async () => {
    if (!name.trim()) return setError("Ponle un nombre al grupo.");
    if (!chosen) return setError("Elige al menos una persona.");
    setBusy(true);
    const err = await onSave({ id: group?.id, name: name.trim(), memberIds: picked });
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      title={group ? "Editar grupo" : "Nuevo grupo"}
      description="Solo las personas del grupo ven sus mensajes. Tú quedas dentro."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            {group ? "Guardar" : "Crear grupo"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error ? (
          <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </p>
        ) : null}
        <Field label="Nombre">
          <Input value={name} maxLength={60} placeholder="Por ejemplo: Recepción, Kinesiología, Turno tarde" onChange={(e) => setName(e.target.value)} />
        </Field>
        <div>
          <p className="mb-1.5 text-sm font-medium text-ink">
            Integrantes <span className="font-normal text-ink-2">({chosen + 1} contigo)</span>
          </p>
          <Input value={query} placeholder="Buscar persona" onChange={(e) => setQuery(e.target.value)} />
          <ul className="mt-2 max-h-[48vh] divide-y divide-line overflow-y-auto rounded-xl border border-line">
            {visible.map((c) => (
              <li key={c.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-surface-2">
                  <input
                    type="checkbox"
                    checked={picked.includes(c.id)}
                    onChange={(e) => setPicked((cur) => (e.target.checked ? [...cur, c.id] : cur.filter((x) => x !== c.id)))}
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-ink">{getDisplayName(c)}</span>
                    <span className="block truncate text-xs text-ink-2">{getContactSubtitle(c)}</span>
                  </span>
                </label>
              </li>
            ))}
            {!visible.length ? <li className="px-3 py-3 text-sm text-ink-2">Nadie coincide con la búsqueda.</li> : null}
          </ul>
        </div>
      </div>
    </SidePanel>
  );
}
