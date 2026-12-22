"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Briefcase, Copy, Pencil, Plus, ShieldCheck, SlidersHorizontal, Trash2, Users } from "lucide-react";
import { Avatar, Badge, Button, Card, CardHeader, EmptyState, ErrorState, Select, SidePanel, SkeletonRows, useConfirm, useToast } from "@/presentation/ui";
import { USER_PERMISSIONS, type ActionMap, type UserPermission } from "@/lib/permissions";
import { PermissionMatrix, type AccessValue } from "./PermissionMatrix";
import { BASE_ROLE_LABEL, HOME_VARIANTS, TEMPLATES, proposeFromTemplate, type BaseRole, type HomeVariant, type TemplateKey, type WizardAnswers } from "@/lib/profiles";
import ProfileWizard, { type ProfileDraft } from "./ProfileWizard";

type Profile = {
  id: string;
  name: string;
  description: string | null;
  baseRole: BaseRole;
  permissions: UserPermission[];
  actions: ActionMap | null;
  homeVariant: HomeVariant;
  hiddenModules: string[];
  menuLayout?: unknown;
  template: string | null;
  people: { id: string; name: string }[];
};
type Member = { id: string; name: string; role: string; isSuperAdmin: boolean; accessProfileId: string | null; permissions: string[]; actions: ActionMap | null; customAccess: boolean };
type MatrixState = { kind: "profile"; profile: Profile; draft: AccessValue } | { kind: "person"; member: Member; draft: AccessValue } | null;

const permLabel = (k: string) => USER_PERMISSIONS.find((p) => p.key === k)?.label ?? k;

async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, { ...init, headers: init?.json !== undefined ? { "Content-Type": "application/json" } : undefined, body: init?.json !== undefined ? JSON.stringify(init.json) : undefined, cache: "no-store" });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(data?.error ?? "No se pudo completar.");
  return data as T;
}

/**
 * Perfiles y cargos (sesión 8, solo Administrador): plantillas listas, asistente de preguntas,
 * vista previa y asignación a las personas del equipo de esta sede.
 */
export default function Perfiles() {
  const toast = useToast();
  const confirm = useConfirm();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [team, setTeam] = useState<Member[]>([]);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [wizard, setWizard] = useState<{ open: boolean; initial: ProfileDraft | null }>({ open: false, initial: null });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [matrix, setMatrix] = useState<MatrixState>(null);
  const [matrixBusy, setMatrixBusy] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setStatus("loading");
    try {
      const json = await api<{ data: { profiles: Profile[]; team: Member[] } }>("/api/perfiles");
      setProfiles(json.data.profiles);
      setTeam(json.data.team);
      setStatus("ready");
    } catch {
      if (!silent) setStatus("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openTemplate = (k: TemplateKey) => {
    const t = TEMPLATES[k];
    const p = proposeFromTemplate(k);
    const taken = profiles.some((x) => x.name === t.name);
    setSaveError(null);
    setWizard({
      open: true,
      initial: { name: taken ? `${t.name} 2` : t.name, description: t.description, baseRole: p.baseRole, permissions: p.permissions, homeVariant: p.homeVariant, hiddenModules: [], template: k, answers: t.answers },
    });
  };

  const openEdit = (p: Profile) => {
    setSaveError(null);
    setWizard({ open: true, initial: { id: p.id, name: p.name, description: p.description ?? "", baseRole: p.baseRole, permissions: p.permissions, homeVariant: p.homeVariant, hiddenModules: p.hiddenModules, menuLayout: p.menuLayout, template: p.template, answers: null as WizardAnswers | null } });
  };

  const save = async (d: ProfileDraft) => {
    setSaving(true);
    setSaveError(null);
    try {
      // Al editar con el asistente se conserva la matriz de acciones actual del cargo (no se pierde al guardar).
      const actions = d.id ? profiles.find((x) => x.id === d.id)?.actions ?? null : null;
      const body = { name: d.name, description: d.description || null, baseRole: d.baseRole, permissions: d.permissions, actions, homeVariant: d.homeVariant, hiddenModules: d.hiddenModules, menuLayout: d.menuLayout ?? null, template: d.template, answers: d.answers };
      if (d.id) await api(`/api/perfiles/${d.id}`, { method: "PATCH", json: body });
      else await api("/api/perfiles", { method: "POST", json: body });
      setWizard({ open: false, initial: null });
      toast({ tone: "success", message: d.id ? `Perfil "${d.name}" guardado. Quienes lo tienen ya ven los cambios.` : `Perfil "${d.name}" creado. Asígnalo abajo a una persona.` });
      void load(true);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  };

  const duplicate = async (p: Profile) => {
    try {
      await api(`/api/perfiles/duplicar/${p.id}`, { method: "POST" });
      toast({ tone: "success", message: `Copia de "${p.name}" creada. Ahora ajústala a lo que necesites.` });
      void load(true);
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo duplicar." });
    }
  };

  const saveMatrix = async () => {
    if (!matrix) return;
    setMatrixBusy(true);
    try {
      if (matrix.kind === "profile") {
        const p = matrix.profile;
        await api(`/api/perfiles/${p.id}`, {
          method: "PATCH",
          json: { name: p.name, description: p.description, baseRole: p.baseRole, permissions: matrix.draft.permissions, actions: matrix.draft.actions, homeVariant: p.homeVariant, hiddenModules: p.hiddenModules, template: p.template },
        });
        toast({ tone: "success", message: `Permisos de "${p.name}" guardados. Quienes lo tienen ya los ven.` });
      } else {
        await api("/api/perfiles/persona", { method: "POST", json: { userId: matrix.member.id, permissions: matrix.draft.permissions, actions: matrix.draft.actions } });
        toast({ tone: "success", message: `Permisos de ${matrix.member.name} guardados. Quedan ajustados a mano.` });
      }
      setMatrix(null);
      void load(true);
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudieron guardar los permisos." });
    } finally {
      setMatrixBusy(false);
    }
  };

  const remove = async (p: Profile) => {
    const ok = await confirm({
      title: `¿Borrar el perfil "${p.name}"?`,
      message: p.people.length ? `${p.people.length} persona(s) lo tienen: conservan sus permisos actuales, pero dejan de estar ligadas al perfil.` : "Nadie lo tiene asignado.",
      confirmLabel: "Borrar perfil",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await api(`/api/perfiles/${p.id}`, { method: "DELETE" });
      toast({ tone: "success", message: `Perfil "${p.name}" borrado.` });
      void load(true);
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo borrar." });
    }
  };

  const assign = async (m: Member, profileId: string) => {
    const before = m.accessProfileId;
    try {
      await api("/api/perfiles/asignar", { method: "POST", json: { userId: m.id, profileId: profileId || null } });
      const name = profiles.find((p) => p.id === profileId)?.name;
      toast({
        tone: "success",
        message: profileId ? `${m.name} ahora es "${name}". Sus permisos cambiaron al tiro.` : `${m.name} ya no tiene perfil (conserva sus permisos).`,
        action: before !== profileId ? { label: "Deshacer", onClick: async () => { await api("/api/perfiles/asignar", { method: "POST", json: { userId: m.id, profileId: before } }); void load(true); } } : undefined,
      });
      void load(true);
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo asignar." });
    }
  };

  if (status === "error") {
    return (
      <Card className="mx-auto max-w-3xl">
        <ErrorState title="No pudimos cargar los perfiles" onRetry={() => void load()} />
      </Card>
    );
  }

  const assignable = team.filter((m) => m.role !== "ADMIN" && !m.isSuperAdmin);

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <nav>
        <Button size="sm" variant="ghost" icon={ArrowLeft} onClick={() => window.location.assign("/equipo")}>Equipo</Button>
      </nav>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[40px] font-bold leading-[1.12] tracking-[-1.5px] text-ink max-sm:text-[30px] max-sm:tracking-[-1px]">Perfiles y cargos</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-2">Arma qué puede hacer cada cargo de la sede respondiendo unas preguntas. Antes de guardar ves cómo le quedará Zensya a esa persona.</p>
        </div>
        <Button icon={Plus} onClick={() => { setSaveError(null); setWizard({ open: true, initial: null }); }}>Crear perfil</Button>
      </header>

      <section aria-labelledby="plantillas">
        <h2 id="plantillas" className="mb-2 text-sm font-semibold text-ink-2">Plantillas listas</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(Object.keys(TEMPLATES) as TemplateKey[]).map((k) => (
            <button key={k} type="button" onClick={() => openTemplate(k)} className="flex flex-col gap-1.5 zs-glass zs-lift rounded-[24px] p-4 text-left transition-colors hover:border-accent hover:bg-accent-soft/40">
              <span className="flex items-center gap-2 font-semibold text-ink"><Briefcase className="h-4 w-4 text-accent-strong" aria-hidden />{TEMPLATES[k].name}</span>
              <span className="text-sm text-ink-2">{TEMPLATES[k].description}</span>
              <span className="mt-auto pt-1 text-sm font-medium text-accent-strong">Usar plantilla</span>
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="perfiles">
        <h2 id="perfiles" className="mb-2 text-sm font-semibold text-ink-2">Perfiles de esta sede</h2>
        {status === "loading" ? (
          <Card><SkeletonRows rows={3} label="Cargando perfiles" /></Card>
        ) : profiles.length === 0 ? (
          <Card><EmptyState icon={ShieldCheck} title="Todavía no hay perfiles" description="Parte con una plantilla o con “Crear perfil”. Las personas sin perfil siguen con sus permisos de siempre." /></Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {profiles.map((p) => (
              <Card key={p.id} className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-lg font-bold text-ink">{p.name}</h3>
                    <p className="text-sm text-ink-2">{BASE_ROLE_LABEL[p.baseRole]} · Inicio {HOME_VARIANTS[p.homeVariant]?.label.toLowerCase() ?? p.homeVariant}</p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button size="sm" variant="ghost" icon={Pencil} onClick={() => openEdit(p)}>Editar</Button>
                    <Button size="sm" variant="ghost" icon={SlidersHorizontal} onClick={() => setMatrix({ kind: "profile", profile: p, draft: { permissions: p.permissions, actions: p.actions } })}>Permisos</Button>
                    <Button size="sm" variant="ghost" icon={Copy} onClick={() => void duplicate(p)} aria-label={`Duplicar ${p.name}`} />
                    <Button size="sm" variant="ghost" icon={Trash2} onClick={() => void remove(p)} aria-label={`Borrar ${p.name}`} />
                  </div>
                </div>
                <ul className="flex flex-wrap gap-1.5">
                  {p.permissions.map((k) => (
                    <li key={k}><Badge tone={k === "CLINICAL_VISITS" ? "warning" : "neutral"}>{permLabel(k)}</Badge></li>
                  ))}
                </ul>
                <p className="flex items-center gap-1.5 text-sm text-ink-2"><Users className="h-4 w-4" aria-hidden />{p.people.length ? p.people.map((x) => x.name).join(", ") : "Nadie lo tiene todavía"}</p>
              </Card>
            ))}
          </div>
        )}
      </section>

      <Card padded={false} className="overflow-hidden">
        <div className="px-5 pt-5">
          <CardHeader title="Quién tiene cada perfil" description="Al asignar un perfil, la persona recibe sus permisos al tiro. Los Administradores ya tienen todo." />
        </div>
        {status === "loading" ? (
          <div className="p-5"><SkeletonRows rows={4} label="Cargando equipo" /></div>
        ) : assignable.length === 0 ? (
          <EmptyState compact title="No hay personas a quien asignar" description="Agrega personas en Equipo." />
        ) : (
          <ul className="mt-3 divide-y divide-line border-t border-line">
            {assignable.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <Avatar name={m.name} size={34} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-ink">{m.name}</span>
                  <span className="block text-xs text-ink-3">{m.role === "DOCTOR" ? "Profesional de salud" : "Equipo administrativo"}</span>
                </span>
                {m.customAccess ? <Badge tone="warning">Ajustado a mano</Badge> : null}
                <Button size="sm" variant="ghost" icon={SlidersHorizontal} onClick={() => setMatrix({ kind: "person", member: m, draft: { permissions: m.permissions, actions: m.actions } })}>Ajustar</Button>
                <Select
                  size="sm"
                  wrapperClassName="w-full sm:w-60"
                  ariaLabel={`Perfil de ${m.name}`}
                  value={m.accessProfileId && profiles.some((p) => p.id === m.accessProfileId) ? m.accessProfileId : ""}
                  onChange={(v) => void assign(m, v)}
                  options={[{ value: "", label: "Sin perfil (permisos a mano)" }, ...profiles.map((p) => ({ value: p.id, label: p.name }))]}
                />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <SidePanel
        open={matrix !== null}
        onClose={() => setMatrix(null)}
        title={matrix?.kind === "person" ? `Permisos de ${matrix.member.name}` : `Permisos de "${matrix?.kind === "profile" ? matrix.profile.name : ""}"`}
        description={matrix?.kind === "person" ? "Cambian solo a esta persona; su cargo no se toca." : "Quienes tienen este cargo reciben los cambios al tiro."}
        width={760}
        footer={
          <>
            <Button variant="ghost" onClick={() => setMatrix(null)}>Cancelar</Button>
            <Button onClick={() => void saveMatrix()} disabled={matrixBusy}>{matrixBusy ? "Guardando…" : "Guardar permisos"}</Button>
          </>
        }
      >
        {matrix ? (
          <PermissionMatrix
            value={matrix.draft}
            baseRole={matrix.kind === "profile" ? matrix.profile.baseRole : matrix.member.role === "DOCTOR" ? "DOCTOR" : "SECRETARY"}
            onChange={(draft) => setMatrix((m) => (m ? { ...m, draft } : m))}
          />
        ) : null}
      </SidePanel>

      <ProfileWizard open={wizard.open} initial={wizard.initial} saving={saving} error={saveError} onClose={() => setWizard({ open: false, initial: null })} onSave={(d) => void save(d)} />
    </div>
  );
}
