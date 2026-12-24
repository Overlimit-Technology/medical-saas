"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { DoorOpen, Plus, Trash2 } from "lucide-react";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { Button, IconButton, Input } from "@/presentation/ui";
import { AutoInput, SettingCard, SettingPage, SettingWait, request, useSetting } from "../kit";

const ClinicMapEditor = dynamic(() => import("@/presentation/boxes/ClinicMapEditor"), { ssr: false });

type Box = { id: string; name: string };

/** «Box 4» si ya hay hasta el 3: así basta con tocar Agregar. */
export function nextBoxName(names: string[]): string {
  const used = names.map((n) => Number(/^box\s*(\d+)$/i.exec(n.trim())?.[1] ?? 0));
  return `Box ${Math.max(0, ...used) + 1}`;
}

/** Mi clínica › Boxes y salas: el nombre se cambia ahí mismo. */
export default function BoxesSettings() {
  const toast = useToast();
  const confirm = useConfirm();
  const boxes = useSetting("/api/boxes", (j) => ({ items: (j.items as Box[]) ?? [] }));
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const items = boxes.value?.items;

  if (!items) {
    return (
      <SettingPage id="boxes">
        <SettingWait error={boxes.error} onRetry={() => void boxes.load()} shape="list" />
      </SettingPage>
    );
  }
  const suggestion = nextBoxName(items.map((b) => b.name));

  async function add() {
    setBusy(true);
    const res = await request("/api/boxes", "POST", { name: name.trim() || suggestion });
    setBusy(false);
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    setName("");
    await boxes.load();
    input.current?.focus();
  }
  async function rename(box: Box, next: string) {
    const res = await request(`/api/boxes/${box.id}`, "PATCH", { name: next });
    if (!res.ok) {
      toast({ message: res.error, tone: "error" });
      return false;
    }
    await boxes.load();
    return true;
  }
  async function remove(box: Box) {
    if (!(await confirm({ title: `¿Eliminar «${box.name}»?`, message: "Ya no se podrá elegir al agendar. Las citas que ya tiene no se borran.", confirmLabel: "Eliminar", tone: "danger" }))) return;
    const res = await request(`/api/boxes/${box.id}`, "DELETE");
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    await boxes.load();
    toast({ message: `«${box.name}» eliminado.`, tone: "success" });
  }

  return (
    <SettingPage id="boxes">
      <SettingCard title="¿En qué lugares atiendes?" hint="Un box, una sala o una camilla. Al agendar se elige uno, y no se juntan dos citas en el mismo.">
        {items.length ? (
          <ul aria-label="Boxes" className="grid gap-2.5 sm:grid-cols-2">
            {items.map((b) => (
              <li key={b.id} className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white/70 py-2 pl-3.5 pr-2">
                <DoorOpen className="h-[18px] w-[18px] shrink-0 text-accent-strong" strokeWidth={1.8} aria-hidden />
                <AutoInput value={b.name} aria-label={`Nombre de ${b.name}`} maxLength={60} onSave={(v) => rename(b, v)} className="min-w-0 flex-1" />
                <IconButton icon={Trash2} label={`Eliminar ${b.name}`} onClick={() => void remove(b)} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="zs-inset rounded-2xl px-4 py-3.5 text-[14.5px] text-ink-2">Todavía no tienes ninguno. Necesitas al menos uno para poder agendar.</p>
        )}
        <form className="flex flex-wrap gap-2.5" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <div className="min-w-[180px] flex-1"><Input ref={input} aria-label="Nombre del nuevo box" placeholder={suggestion} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <Button type="submit" icon={Plus} loading={busy}>Agregar</Button>
        </form>
      </SettingCard>

      <SettingCard title="Plano de la clínica" hint="Un dibujo para mostrarle a alguien nuevo dónde queda cada box. Es opcional." action={plan ? null : <Button variant="secondary" onClick={() => setPlan(true)}>Abrir el plano</Button>}>
        {plan ? <ClinicMapEditor canEdit /> : null}
      </SettingCard>
    </SettingPage>
  );
}
