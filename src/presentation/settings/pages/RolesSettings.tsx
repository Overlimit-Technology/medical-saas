"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Copy, Plus, Trash2, UserPlus } from "lucide-react";
import { profileMenu, type MenuLayout } from "@/lib/menu";
import type { ActionMap } from "@/lib/permissions";
import { HOME_VARIANTS, ROLE_PRESETS, enforceLegalMinimum, roleFromPreset, type BaseRole, type HomeVariant, type PresetKey } from "@/lib/profiles";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import MenuEditor from "@/presentation/shell/MenuEditor";
import { Button, Field, Input } from "@/presentation/ui";
import { Choice, ItemList, ItemRow, SaveBar, SettingCard, SettingPage, SettingWait, linkButton, request, useSetting } from "../kit";
import { cleanLimits } from "@/lib/accessLimits";
import { AccessEditor } from "./AccessEditor";

type Draft = { name: string; description: string | null; baseRole: BaseRole; permissions: string[]; actions: ActionMap | null; homeVariant: HomeVariant; hiddenModules: string[]; menuLayout: unknown; template: string | null };
type Role = Draft & { id: string; people: { id: string; name: string }[] };
type Member = { id: string; name: string; accessProfileId: string | null; customAccess: boolean };

const toDraft = (r: Draft): Draft => ({ name: r.name, description: r.description, baseRole: r.baseRole, permissions: r.permissions, actions: cleanLimits(r.permissions, r.actions), homeVariant: r.homeVariant, hiddenModules: r.hiddenModules, menuLayout: r.menuLayout ?? null, template: r.template });
const same = (a: Draft, b: Draft) => JSON.stringify({ ...a, permissions: [...a.permissions].sort() }) === JSON.stringify({ ...b, permissions: [...b.permissions].sort() });
const names = (list: { name: string }[]) => (list.length > 3 ? `${list.slice(0, 2).map((p) => p.name).join(", ")} y ${list.length - 2} más` : list.map((p) => p.name).join(", "));

/** Equipo y seguridad › Cargos: qué puede hacer cada uno. Quién tiene cada cargo se elige en Personas. */
export default function RolesSettings() {
  const toast = useToast();
  const confirm = useConfirm();
  const data = useSetting("/api/perfiles", (j) => j.data as { profiles: Role[]; team: Member[] });
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);

  if (!data.value) {
    return (
      <SettingPage id="profiles">
        <SettingWait error={data.error} onRetry={() => void data.load()} shape="list" />
      </SettingPage>
    );
  }
  const { profiles, team } = data.value;

  async function run(url: string, method: string, body: unknown, ok: string) {
    setBusy(true);
    const res = await request<{ item?: { id: string } }>(url, method, body);
    setBusy(false);
    if (!res.ok) {
      toast({ message: res.error, tone: "error" });
      return null;
    }
    toast({ message: ok, tone: "success" });
    await data.load();
    return res.data;
  }
  async function create(d: Draft) {
    const res = await run("/api/perfiles", "POST", d, `Cargo «${d.name}» listo. Ahora elige quién lo tiene en Personas.`);
    if (res) {
      setFresh(null);
      setAdding(false);
    }
  }
  async function remove(r: Role) {
    const message = r.people.length ? `${names(r.people)} ${r.people.length === 1 ? "queda" : "quedan"} sin cargo, pero ${r.people.length === 1 ? "sigue pudiendo" : "siguen pudiendo"} hacer lo mismo que hoy.` : "Nadie lo tiene.";
    if (await confirm({ title: `¿Eliminar el cargo «${r.name}»?`, message, confirmLabel: "Eliminar", tone: "danger" })) await run(`/api/perfiles/${r.id}`, "DELETE", undefined, "Cargo eliminado.");
  }
  function pick(key: PresetKey | "OTRO") {
    if (key === "OTRO") return setFresh({ name: "", description: null, baseRole: "SECRETARY", permissions: ["TAREAS", "CHAT"], actions: null, homeVariant: "recepcion", hiddenModules: [], menuLayout: null, template: null });
    const preset = ROLE_PRESETS.find((p) => p.key === key)!;
    const role = roleFromPreset(key);
    const taken = profiles.some((p) => p.name === preset.name);
    setFresh({ name: taken ? `${preset.name} 2` : preset.name, description: preset.hint, baseRole: role.baseRole, permissions: role.permissions, actions: null, homeVariant: role.homeVariant, hiddenModules: [], menuLayout: null, template: key });
  }

  return (
    <SettingPage
      id="profiles"
      actions={
        <>
          <Link href="/equipo" className={linkButton()}><UserPlus className="h-[18px] w-[18px]" aria-hidden /> Personas</Link>
          {adding ? null : <Button icon={Plus} onClick={() => setAdding(true)}>Agregar cargo</Button>}
        </>
      }
    >
      {adding ? (
        <SettingCard title={fresh ? "Cargo nuevo" : "¿Qué hará en la clínica?"} hint={fresh ? "Revisa lo que puede hacer y guárdalo." : "Elige el más parecido. Después puedes cambiarlo."} action={<Button variant="ghost" onClick={() => { setAdding(false); setFresh(null); }}>Cancelar</Button>}>
          {fresh ? (
            <RoleEditor key={fresh.template ?? "otro"} initial={fresh} isNew people={[]} own={[]} busy={busy} onSave={create} />
          ) : (
            <Choice cards label="Cargos listos para usar" value={null as string | null} options={[...ROLE_PRESETS.map((p) => ({ value: p.key as string, label: p.name, hint: p.hint })), { value: "OTRO", label: "Otro", hint: "Partes de cero y eliges tú." }]} onChange={(v) => pick(v as PresetKey | "OTRO")} />
          )}
        </SettingCard>
      ) : null}
      {profiles.length ? (
        <SettingCard>
          <ItemList label="Cargos">
            {profiles.map((r) => (
              <ItemRow key={r.id} title={r.name} detail={r.people.length ? names(r.people) : "Nadie lo tiene todavía"} open={open === r.id} onToggle={() => setOpen(open === r.id ? null : r.id)}>
                <RoleEditor
                  key={JSON.stringify(toDraft(r))}
                  initial={toDraft(r)}
                  people={r.people}
                  own={team.filter((m) => m.accessProfileId === r.id && m.customAccess)}
                  busy={busy}
                  onSave={(d) => void run(`/api/perfiles/${r.id}`, "PATCH", d, r.people.length ? "Guardado. Quienes tienen el cargo ya ven el cambio." : "Guardado.")}
                />
                <div className="flex flex-wrap gap-2 border-t border-slate-200/80 pt-4">
                  <Button size="sm" variant="ghost" icon={Copy} onClick={() => void run(`/api/perfiles/duplicar/${r.id}`, "POST", undefined, `Copia de «${r.name}» lista.`)}>Hacer una copia</Button>
                  <Button size="sm" variant="ghost" icon={Trash2} className="!text-danger" onClick={() => void remove(r)}>Eliminar cargo</Button>
                </div>
              </ItemRow>
            ))}
          </ItemList>
        </SettingCard>
      ) : adding ? null : (
        <SettingCard title="Todavía no hay cargos" hint="Con un cargo eliges una sola vez qué puede hacer recepción, por ejemplo, y sirve para todas las personas que trabajan ahí." />
      )}
    </SettingPage>
  );
}

function RoleEditor({ initial, isNew, people, own, busy, onSave }: { initial: Draft; isNew?: boolean; people: { name: string }[]; own: { name: string }[]; busy: boolean; onSave: (d: Draft) => void }) {
  const [d, setD] = useState<Draft>(initial);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const ctx = useMemo(() => ({ role: d.baseRole, permissions: d.permissions }), [d.baseRole, d.permissions]);
  const menu = useMemo(() => profileMenu({ hiddenModules: d.hiddenModules, menuLayout: d.menuLayout }), [d.hiddenModules, d.menuLayout]);
  const ready = d.name.trim().length > 0;
  return (
    <div className="flex flex-col gap-6">
      <Field label="Nombre del cargo" className="max-w-[420px]"><Input value={d.name} maxLength={60} placeholder="Recepción" onChange={(e) => set({ name: e.target.value })} /></Field>
      {isNew && !d.template ? (
        <Choice
          label="¿Atiende pacientes?"
          value={d.baseRole}
          options={[{ value: "SECRETARY", label: "No" }, { value: "DOCTOR", label: "Sí, es profesional de salud" }]}
          onChange={(baseRole) => set({ baseRole, homeVariant: baseRole === "DOCTOR" ? "profesional" : "recepcion", permissions: baseRole === "DOCTOR" ? Array.from(new Set([...d.permissions, "AGENDA", "CLINICAL_VISITS"])) : enforceLegalMinimum(baseRole, d.permissions) })}
        />
      ) : null}
      <section aria-label="Qué puede hacer">
        <h3 className="mb-3 font-display text-[17px] font-bold text-ink">¿Qué puede hacer?</h3>
        <AccessEditor value={{ permissions: d.permissions, actions: d.actions }} baseRole={d.baseRole} onChange={(a) => set(a)} />
      </section>
      <Choice label="¿Qué ve al entrar?" hint={HOME_VARIANTS[d.homeVariant]?.description} value={d.homeVariant} options={(Object.keys(HOME_VARIANTS) as HomeVariant[]).map((k) => ({ value: k, label: HOME_VARIANTS[k].label }))} onChange={(homeVariant) => set({ homeVariant })} />
      <details className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
        <summary className="cursor-pointer text-[14.5px] font-semibold text-accent-strong">Ordenar el menú con el que parte</summary>
        <p className="mb-3 mt-2 text-[14px] leading-relaxed text-ink-2">Después cada persona puede armar el suyo. Ocultar algo aquí no le quita el permiso.</p>
        <div className="max-w-[340px]"><MenuEditor ctx={ctx} value={menu} onChange={(m: MenuLayout) => set({ hiddenModules: m.hidden, menuLayout: { ...m, hidden: [] } })} /></div>
      </details>
      {own.length ? <p className="text-[14.5px] leading-relaxed text-ink-2">{names(own)} {own.length === 1 ? "tiene permisos propios: estos cambios no le llegan" : "tienen permisos propios: estos cambios no les llegan"}.</p> : null}
      {isNew ? (
        <Button className="self-start" loading={busy} disabled={!ready} onClick={() => onSave({ ...d, name: d.name.trim() })}>Guardar cargo</Button>
      ) : (
        <SaveBar dirty={!same(d, initial)} saving={busy} disabled={!ready} onDiscard={() => setD(initial)} onSave={() => onSave({ ...d, name: d.name.trim() })} label={people.length ? `Guardar para ${people.length === 1 ? "1 persona" : `${people.length} personas`}` : "Guardar"} />
      )}
    </div>
  );
}
