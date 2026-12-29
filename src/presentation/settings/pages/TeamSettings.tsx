"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, IdCard, LockOpen, Search, UserCheck, UserMinus, UserPlus } from "lucide-react";
import type { ActionMap } from "@/lib/permissions";
import { ROLE_PRESETS, roleFromPreset, type BaseRole, type PresetKey } from "@/lib/profiles";
import { formatRun, isValidRun, runProblem } from "@/lib/run";
import { ProfessionSelect, type ProfessionValue } from "@/presentation/doctors/ProfessionSelect";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { Avatar, Badge, Button, Field, Input, Select, normalizeText } from "@/presentation/ui";
import { AutoInput, Banner, Choice, Fold, ItemList, ItemRow, Multi, SaveBar, SettingCard, SettingPage, SettingWait, linkButton, request, useSetting } from "../kit";
import { cleanLimits } from "@/lib/accessLimits";
import type { OwnHours } from "@/lib/clinic/ownHours";
import VideoRoom from "../team/VideoRoom";
import WorkHours, { type ClinicHours } from "../team/WorkHours";
import { AccessEditor, type Access } from "./AccessEditor";

type Person = {
  id: string;
  email: string;
  role: "ADMIN" | BaseRole;
  isSuperAdmin: boolean;
  permissions: string[];
  actions: ActionMap | null;
  customAccess: boolean;
  accessProfileId: string | null;
  lastLoginAt: string | null;
  /** Solo quienes atienden: sus días y horas en esta sede (null = los de la clínica) y cuánto duran sus citas. */
  weeklyHours: OwnHours | null;
  visitMinutes: number | null;
  videoLink: string | null;
  profile: { firstName: string; lastName: string; phone: string | null; rut: string | null } | null;
  doctorProfile: { rut: string | null; specialty: string | null; professionId: string | null; profession: { id: string; name: string } | null } | null;
};
type Former = { id: string; name: string; job: string; upcoming: number; nextAppointmentId: string | null };
type Role = { id: string; name: string; description: string | null; baseRole: BaseRole; permissions: string[]; actions: ActionMap | null; template: string | null };

const fullName = (p: Person) => (p.profile ? `${p.profile.firstName} ${p.profile.lastName}`.trim() : p.email);
const appointments = (n: number) => (n === 1 ? "1 cita agendada" : `${n} citas agendadas`);
const isAdmin = (p: Person) => p.role === "ADMIN" || p.isSuperAdmin;
const hour = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

/** Equipo y seguridad › Personas: quién entra a Zensya, su cargo y sus datos. Todo se cambia tocando el nombre. */
export default function TeamSettings({ admin, me, openId }: { admin: boolean; me: string; openId?: string }) {
  const team = useSetting("/api/users", (j) => ({ people: (j.items as Person[]) ?? [], clinic: j.clinic as ClinicHours }));
  const former = useSetting(admin ? "/api/users/former" : null, (j) => (j.items as Former[]) ?? []);
  const [loadedRoles, setRoles] = useState<Role[] | null>(null);
  const roles = useMemo(() => loadedRoles ?? [], [loadedRoles]);
  const [open, setOpen] = useState<string | null>(openId ?? null);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");

  const loadRoles = useCallback(async () => {
    const res = await request<{ data: { profiles: Role[] } }>("/api/perfiles");
    setRoles((old) => (res.ok ? res.data.data.profiles : (old ?? [])));
  }, []);
  useEffect(() => {
    if (admin) void loadRoles();
  }, [admin, loadRoles]);

  // Llegando desde un enlace a una persona, su fila queda a la vista.
  const loaded = Boolean(team.value) && (!admin || loadedRoles !== null);
  useEffect(() => {
    if (loaded && openId) document.getElementById(`persona-${openId}`)?.scrollIntoView({ block: "center" });
  }, [loaded, openId]);

  const people = useMemo(() => [...(team.value?.people ?? [])].sort((a, b) => fullName(a).localeCompare(fullName(b), "es")), [team.value]);
  const q = normalizeText(query.trim());
  const shown = q ? people.filter((p) => normalizeText(`${fullName(p)} ${p.email} ${job(p, roles)}`).includes(q)) : people;
  const reload = async () => {
    await Promise.all([team.load(), former.load(), admin ? loadRoles() : null]);
  };

  return (
    <SettingPage
      id="users"
      actions={
        <>
          {admin ? <Link href="/equipo/perfiles" className={linkButton()}><IdCard className="h-[18px] w-[18px]" aria-hidden /> Cargos</Link> : null}
          <Link href="/vacaciones" className={linkButton()}><CalendarDays className="h-[18px] w-[18px]" aria-hidden /> Vacaciones</Link>
          {adding ? null : <Button icon={UserPlus} onClick={() => setAdding(true)}>Agregar persona</Button>}
        </>
      }
    >
      {adding ? <AddPerson admin={admin} roles={roles} onClose={() => setAdding(false)} onAdded={async (id) => { setAdding(false); await reload(); setOpen(id); }} /> : null}
      {!loaded ? (
        <SettingWait error={team.error} onRetry={() => void team.load()} shape="list" />
      ) : (
        <SettingCard>
          {people.length > 8 ? (
            <span className="relative block max-w-[420px]">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 z-10 h-[18px] w-[18px] -translate-y-1/2 text-ink-3" aria-hidden />
              <Input aria-label="Buscar a alguien del equipo" placeholder="Buscar por nombre o cargo" value={query} onChange={(e) => setQuery(e.target.value)} className="w-full pl-10" />
            </span>
          ) : null}
          <ItemList label="Personas del equipo">
            {shown.map((p) => (
              <ItemRow
                key={p.id}
                row={{ id: `persona-${p.id}` }}
                lead={<Avatar name={fullName(p)} size={38} />}
                title={fullName(p)}
                detail={job(p, roles)}
                open={open === p.id}
                onToggle={() => setOpen(open === p.id ? null : p.id)}
                badge={p.id === me ? <Badge tone="neutral">Tú</Badge> : !isAdmin(p) && !p.permissions.length ? <Badge tone="warning">Falta su cargo</Badge> : p.role === "DOCTOR" && !p.doctorProfile?.professionId ? <Badge tone="warning">Falta su profesión</Badge> : null}
              >
                <PersonEditor person={p} admin={admin} mine={p.id === me} roles={roles} clinic={team.value!.clinic} reload={reload} />
              </ItemRow>
            ))}
          </ItemList>
          {q && !shown.length ? <p className="text-[15px] text-ink-2">No hay nadie con «{query.trim()}».</p> : null}
        </SettingCard>
      )}
      {loaded && former.value?.length ? <FormerPeople people={former.value} reload={reload} /> : null}
    </SettingPage>
  );
}

/** «Kinesiología · Coordinación», «Administración». */
function job(p: Person, roles: Role[]) {
  if (isAdmin(p)) return "Administración";
  const role = roles.find((r) => r.id === p.accessProfileId)?.name;
  return [p.role === "DOCTOR" ? (p.doctorProfile?.profession?.name ?? "Profesional") : null, role ?? (p.role === "DOCTOR" ? null : "Equipo administrativo")].filter(Boolean).join(" · ");
}

function PersonEditor({ person: p, admin, mine, roles, clinic, reload }: { person: Person; admin: boolean; mine: boolean; roles: Role[]; clinic: ClinicHours; reload: () => Promise<void> }) {
  const toast = useToast();
  const confirm = useConfirm();
  const name = p.profile?.firstName ?? fullName(p);
  const [busy, setBusy] = useState(false);
  const [profession, setProfession] = useState<ProfessionValue>({ professionId: p.doctorProfile?.professionId ?? "", professionName: "" });

  async function save(patch: Record<string, unknown>) {
    const res = await request(`/api/doctors/${p.id}`, "PATCH", patch);
    if (!res.ok) toast({ message: res.error, tone: "error" });
    else await reload();
    return res.ok;
  }
  async function act(url: string, method: string, body: unknown, done: string) {
    setBusy(true);
    const res = await request(url, method, body);
    setBusy(false);
    toast(res.ok ? { message: done, tone: "success" } : { message: res.error, tone: "error" });
    if (res.ok) await reload();
  }
  async function remove() {
    setBusy(true);
    const left = p.role === "DOCTOR" ? await request<{ upcoming: number }>(`/api/users/${p.id}`) : null;
    setBusy(false);
    const pending = left?.ok ? left.data.upcoming : 0;
    if (
      !(await confirm({
        title: `¿Quitar a ${name} del equipo?`,
        message: `${pending ? `Tiene ${appointments(pending)}: no se borran, pero tendrás que pasarlas a otra persona en la Agenda. ` : ""}Ya no podrá entrar a Zensya. Lo que hizo queda guardado con su nombre, y si vuelve le das acceso de nuevo.`,
        confirmLabel: "Quitar del equipo",
        tone: "danger",
      }))
    )
      return;
    await act(`/api/users/${p.id}`, "DELETE", undefined, `${name} ya no puede entrar.`);
  }

  const options = roles.filter((r) => r.baseRole === p.role);
  const current = options.find((r) => r.id === p.accessProfileId);
  const rut = p.doctorProfile?.rut ?? p.profile?.rut ?? "";
  return (
    <>
      {isAdmin(p) ? (
        <p className="text-[15px] text-ink-2">Puede ver y cambiar todo en la clínica.</p>
      ) : admin && !mine ? (
        <div className="flex flex-col gap-3">
          <Field label="Cargo" hint={current?.description ?? undefined} className="max-w-[420px]">
            <Select
              ariaLabel={`Cargo de ${name}`}
              value={current?.id ?? ""}
              disabled={busy}
              searchable={false}
              onChange={(id) => (id ? void act("/api/perfiles/asignar", "POST", { userId: p.id, profileId: id }, `${name} ya tiene su cargo nuevo.`) : undefined)}
              options={[...(current ? [] : [{ value: "", label: p.permissions.length ? "Sin cargo, con permisos propios" : "Elige su cargo" }]), ...options.map((r) => ({ value: r.id, label: r.name }))]}
            />
          </Field>
          {options.length ? null : <p className="text-[14.5px] text-ink-2">Todavía no hay cargos para {p.role === "DOCTOR" ? "quienes atienden" : "el equipo administrativo"}. <Link href="/equipo/perfiles" className="font-semibold text-accent-strong hover:underline">Agregar uno</Link></p>}
          {current && p.customAccess ? (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[14.5px] text-ink-2">
              Tiene permisos distintos a los de su cargo.
              <Button size="sm" variant="secondary" loading={busy} onClick={() => void act("/api/perfiles/asignar", "POST", { userId: p.id, profileId: current.id }, `${name} volvió a los permisos de su cargo.`)}>Usar los del cargo</Button>
            </p>
          ) : null}
          <OwnAccess person={p} name={name} onSave={(a) => act("/api/perfiles/persona", "POST", { userId: p.id, ...a }, `Permisos de ${name} guardados.`)} busy={busy} />
        </div>
      ) : null}

      {admin ? (
        <div className="grid gap-x-4 gap-y-3.5 sm:grid-cols-2">
          <Field label="Nombre"><AutoInput value={p.profile?.firstName ?? ""} maxLength={60} onSave={(firstName) => save({ firstName })} /></Field>
          <Field label="Apellido"><AutoInput value={p.profile?.lastName ?? ""} maxLength={60} onSave={(lastName) => save({ lastName })} /></Field>
          <Field label="RUT">
            <AutoInput
              value={rut}
              maxLength={20}
              onSave={async (v) => {
                const problem = runProblem(v);
                if (problem) toast({ message: problem, tone: "error" });
                return problem ? false : save({ rut: isValidRun(v) ? formatRun(v) : v });
              }}
            />
          </Field>
          <Field label="Teléfono"><AutoInput value={p.profile?.phone ?? ""} emptyOk maxLength={30} inputMode="tel" onSave={(phone) => save({ phone: phone || null })} /></Field>
          {p.role === "DOCTOR" ? (
            <>
              <Field label="Profesión">
                <ProfessionSelect
                  value={profession}
                  onChange={(v) => {
                    setProfession(v);
                    if (v.professionId && v.professionId !== p.doctorProfile?.professionId) void save({ professionId: v.professionId });
                  }}
                />
              </Field>
              <Field label="Especialidad" optional><AutoInput value={p.doctorProfile?.specialty ?? ""} emptyOk maxLength={80} placeholder="Columna, deportiva…" onSave={(specialty) => save({ specialty: specialty || null })} /></Field>
              {profession.professionName.trim() ? <Button size="sm" className="self-start" onClick={() => void save({ professionName: profession.professionName.trim() })}>Guardar «{profession.professionName.trim()}»</Button> : null}
            </>
          ) : null}
        </div>
      ) : null}
      {admin && p.role === "DOCTOR" ? <WorkHours id={p.id} name={name} saved={{ weeklyHours: p.weeklyHours, visitMinutes: p.visitMinutes }} clinic={clinic} onSaved={reload} /> : null}
      {admin && p.role === "DOCTOR" ? <VideoRoom url={`/api/doctors/${p.id}`} method="PATCH" saved={p.videoLink} onSaved={() => void reload()} /> : null}
      <p className="text-[14.5px] text-ink-2">Entra con {p.email}{p.lastLoginAt ? "" : ". Todavía no ha entrado"}.</p>
      {admin && !mine ? <SignInHelp id={p.id} name={name} /> : null}
      {mine ? <Link href="/mi-cuenta" className={`${linkButton()} self-start`}>Cambiar mi foto o mi contraseña</Link> : admin && !p.isSuperAdmin ? <Button size="sm" variant="ghost" icon={UserMinus} className="self-start !text-danger" loading={busy} onClick={() => void remove()}>Quitar del equipo</Button> : null}
    </>
  );
}

/** Quienes ya no están: sus citas pendientes quedan a la vista y se les puede devolver el acceso. */
function FormerPeople({ people, reload }: { people: Former[]; reload: () => Promise<void> }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);

  async function restore(p: Former) {
    if (!(await confirm({ title: `¿Volver a darle acceso a ${p.name}?`, message: "Entrará con el mismo correo y contraseña de antes, y con el cargo que tenía.", confirmLabel: "Darle acceso" }))) return;
    setBusy(p.id);
    const res = await request("/api/users/former", "POST", { userId: p.id });
    setBusy(null);
    toast(res.ok ? { message: `${p.name} ya puede entrar.`, tone: "success" } : { message: res.error, tone: "error" });
    if (res.ok) await reload();
  }

  return (
    <>
      {people.filter((p) => p.upcoming).map((p) => (
        <Banner key={p.id} tone="warning" action={<Link href={`/agenda?cita=${p.nextAppointmentId}`} className={linkButton()}>Ver en la Agenda</Link>}>
          {p.name} ya no está en el equipo y le {p.upcoming === 1 ? "queda" : "quedan"} {appointments(p.upcoming)}. Pásalas a otra persona.
        </Banner>
      ))}
      <Fold title={`Ya no están en el equipo (${people.length})`}>
        <ul aria-label="Ya no están en el equipo" className="flex flex-col gap-2">
          {people.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2.5 rounded-2xl border border-slate-200 bg-white/70 px-4 py-3">
              <Avatar name={p.name} size={38} />
              <span className="min-w-0 flex-1 basis-[180px]">
                <span className="block text-[15.5px] font-semibold text-ink">{p.name}</span>
                <span className="block text-[14px] text-ink-2">{p.job}</span>
              </span>
              <Button size="sm" variant="secondary" icon={UserCheck} loading={busy === p.id} disabled={busy !== null} onClick={() => void restore(p)}>Volver a darle acceso</Button>
            </li>
          ))}
        </ul>
      </Fold>
    </>
  );
}

/** Excepciones: cambiar algo solo a esta persona, sin tocar el cargo. */
function OwnAccess({ person: p, name, busy, onSave }: { person: Person; name: string; busy: boolean; onSave: (a: Access) => Promise<void> }) {
  const initial: Access = useMemo(() => ({ permissions: p.permissions, actions: cleanLimits(p.permissions, p.actions) }), [p.permissions, p.actions]);
  const [draft, setDraft] = useState(initial);
  useEffect(() => setDraft(initial), [initial]);
  const key = (a: Access) => JSON.stringify([[...a.permissions].sort(), a.actions]);
  return (
    <details className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
      <summary className="cursor-pointer text-[14.5px] font-semibold text-accent-strong">Cambiar qué puede hacer, solo {name}</summary>
      <div className="mt-4 flex flex-col gap-5">
        <AccessEditor value={draft} baseRole={p.role === "DOCTOR" ? "DOCTOR" : "SECRETARY"} onChange={setDraft} />
        <SaveBar dirty={key(draft) !== key(initial)} saving={busy} onDiscard={() => setDraft(initial)} onSave={() => void onSave(draft)} />
      </div>
    </details>
  );
}

/** Si no puede entrar: solo se ve cuando hay algo que resolver. */
function SignInHelp({ id, name }: { id: string; name: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [state, setState] = useState<{ locked: boolean; lockedUntil: string | null; twoFactorEnabled: boolean } | null>(null);
  const load = useCallback(async () => {
    const res = await request<{ locked: boolean; lockedUntil: string | null; twoFactorEnabled: boolean }>(`/api/users/${id}/security`);
    if (res.ok) setState(res.data);
  }, [id]);
  useEffect(() => void load(), [load]);
  async function act(action: "unlock" | "reset2fa", done: string) {
    const res = await request(`/api/users/${id}/security`, "POST", { action });
    toast(res.ok ? { message: done, tone: "success" } : { message: res.error, tone: "error" });
    if (res.ok) await load();
  }
  if (!state?.locked && !state?.twoFactorEnabled) return null;
  return (
    <>
      {state.locked ? (
        <Banner tone="warning" action={<Button size="sm" icon={LockOpen} onClick={() => void act("unlock", `${name} ya puede intentar otra vez.`)}>Desbloquear</Button>}>
          {name} no puede entrar{state.lockedUntil ? ` hasta las ${hour(state.lockedUntil)}` : ""}: se equivocó varias veces de contraseña.
        </Banner>
      ) : null}
      {state.twoFactorEnabled ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[14.5px] text-ink-2">
          Al entrar usa un código de su teléfono.
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              if (await confirm({ title: `¿${name} perdió su teléfono?`, message: "Entrará solo con su contraseña y podrá activar el código en su teléfono nuevo. Hazlo solo si te lo pidió en persona o por teléfono.", confirmLabel: "Quitar el código" })) await act("reset2fa", `${name} ya puede entrar sin el código.`);
            }}
          >
            Perdió su teléfono
          </Button>
        </p>
      ) : null}
    </>
  );
}

const CLEAN = { firstName: "", lastName: "", rut: "", email: "" };

function AddPerson({ admin, roles, onClose, onAdded }: { admin: boolean; roles: Role[]; onClose: () => void; onAdded: (id: string) => Promise<void> }) {
  const toast = useToast();
  const [what, setWhat] = useState<string | null>(null);
  const [form, setForm] = useState(CLEAN);
  const [profession, setProfession] = useState<ProfessionValue>({ professionId: "", professionName: "" });
  const [clinics, setClinics] = useState<{ id: string; name: string }[]>([]);
  const [clinicIds, setClinicIds] = useState<string[]>([]);
  const [errors, setErrors] = useState<Partial<Record<keyof typeof CLEAN | "what" | "clinics" | "send", string>>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void request<{ items: { id: string; name: string }[]; activeClinicId: string | null }>("/api/clinics/my").then((res) => {
      if (!res.ok) return;
      setClinics(res.data.items ?? []);
      setClinicIds([res.data.activeClinicId ?? res.data.items?.[0]?.id].filter((x): x is string => Boolean(x)));
    });
  }, []);

  // Los cargos de la clínica y, de los que faltan, los listos para usar. Así no hay que crear el cargo antes.
  const options = useMemo(() => {
    if (!admin) return [{ value: "base:DOCTOR", label: "Atiende pacientes", hint: "Administración le dará su cargo después." }, { value: "base:SECRETARY", label: "No atiende pacientes", hint: "Administración le dará su cargo después." }];
    const presets = ROLE_PRESETS.filter((p) => !roles.some((r) => r.template === p.key || r.name.toLowerCase() === p.name.toLowerCase() || (p.key === "PROFESIONAL" && r.baseRole === "DOCTOR")));
    return [
      ...roles.map((r) => ({ value: `role:${r.id}`, label: r.name, hint: r.description ?? "" })),
      ...presets.map((p) => ({ value: `preset:${p.key}`, label: p.name, hint: p.hint })),
      { value: "admin", label: "Administración", hint: "Ve y cambia todo, incluso los permisos de los demás." },
    ];
  }, [admin, roles]);
  const role = what?.startsWith("role:") ? roles.find((r) => `role:${r.id}` === what) : undefined;
  const preset = what?.startsWith("preset:") ? (what.slice(7) as PresetKey) : null;
  const base: "ADMIN" | BaseRole | null = what === "admin" ? "ADMIN" : role ? role.baseRole : preset ? roleFromPreset(preset).baseRole : what === "base:DOCTOR" ? "DOCTOR" : what ? "SECRETARY" : null;
  const set = (key: keyof typeof CLEAN) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm({ ...form, [key]: e.target.value });
    setErrors({ ...errors, [key]: undefined, send: undefined });
  };

  async function submit() {
    const next: typeof errors = {};
    if (!base) next.what = "Elige qué hará en la clínica.";
    if (!form.firstName.trim()) next.firstName = "Falta su nombre.";
    if (!form.lastName.trim()) next.lastName = "Falta su apellido.";
    if (!form.rut.trim()) next.rut = "Falta su RUT.";
    else if (runProblem(form.rut)) next.rut = runProblem(form.rut)!;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) next.email = "Escribe un correo válido.";
    if (!clinicIds.length && clinics.length) next.clinics = "Elige al menos una sede.";
    setErrors(next);
    if (Object.keys(next).length || !base) return;
    setBusy(true);
    const plan = preset ? roleFromPreset(preset) : null;
    const res = await request<{ item: { id: string } }>("/api/users", "POST", {
      email: form.email.trim(),
      role: base,
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      rut: isValidRun(form.rut) ? formatRun(form.rut) : form.rut.trim(),
      permissions: role?.permissions ?? plan?.permissions ?? [],
      ...(clinicIds.length ? { clinicIds } : {}),
      ...(base === "DOCTOR" ? (profession.professionId ? { professionId: profession.professionId } : { professionName: profession.professionName.trim() || undefined }) : {}),
    });
    if (!res.ok) {
      setBusy(false);
      return setErrors({ send: res.error });
    }
    const id = res.data.item.id;
    if (role || preset) {
      let roleId = role?.id;
      if (!roleId && preset && plan) {
        const def = ROLE_PRESETS.find((p) => p.key === preset)!;
        const made = await request<{ item: { id: string } }>("/api/perfiles", "POST", { name: def.name, description: def.hint, baseRole: plan.baseRole, permissions: plan.permissions, homeVariant: plan.homeVariant, hiddenModules: [], template: preset });
        if (made.ok) roleId = made.data.item.id;
      }
      const given = roleId ? await request("/api/perfiles/asignar", "POST", { userId: id, profileId: roleId }) : null;
      if (!given?.ok) toast({ message: "Quedó en el equipo, pero sin cargo. Elígelo en su fila.", tone: "error" });
    }
    toast({ message: `Listo. ${form.firstName.trim()} recibirá un correo con su contraseña para entrar.`, tone: "success" });
    await onAdded(id);
  }

  return (
    <SettingCard title="Agregar persona" hint="Le llega un correo con su contraseña para entrar.">
      <form className="flex flex-col gap-5" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div>
          <Choice label="¿Qué hará en la clínica?" hint={options.find((o) => o.value === what)?.hint || undefined} value={what} options={options.map(({ value, label }) => ({ value, label }))} onChange={(v) => { setWhat(v); setErrors({ ...errors, what: undefined }); }} />
          {errors.what ? <p role="alert" className="mt-2 text-[14px] text-danger">{errors.what}</p> : null}
        </div>
        <div className="grid gap-x-4 gap-y-3.5 sm:grid-cols-2">
          <Field label="Nombre" error={errors.firstName}><Input value={form.firstName} maxLength={60} autoComplete="off" onChange={set("firstName")} /></Field>
          <Field label="Apellido" error={errors.lastName}><Input value={form.lastName} maxLength={60} autoComplete="off" onChange={set("lastName")} /></Field>
          <Field label="RUT" error={errors.rut}><Input value={form.rut} maxLength={20} autoComplete="off" placeholder="12.345.678-5" onChange={set("rut")} onBlur={() => isValidRun(form.rut) && setForm((f) => ({ ...f, rut: formatRun(f.rut) }))} /></Field>
          <Field label="Correo" error={errors.email}><Input type="email" value={form.email} maxLength={120} autoComplete="off" onChange={set("email")} /></Field>
          {base === "DOCTOR" ? <Field label="Profesión" hint="Con ella Zensya elige qué ficha usar."><ProfessionSelect value={profession} onChange={setProfession} /></Field> : null}
        </div>
        {clinics.length > 1 ? (
          <div>
            <Multi label="¿En qué sedes trabajará?" values={clinicIds} options={clinics.map((c) => ({ value: c.id, label: c.name }))} onChange={(v) => { setClinicIds(v); setErrors({ ...errors, clinics: undefined }); }} />
            {errors.clinics ? <p role="alert" className="mt-2 text-[14px] text-danger">{errors.clinics}</p> : null}
          </div>
        ) : null}
        {errors.send ? <Banner tone="danger">{errors.send}</Banner> : null}
        <div className="flex gap-2"><Button type="submit" loading={busy}>Agregar y enviar correo</Button><Button variant="ghost" onClick={onClose}>Cancelar</Button></div>
      </form>
    </SettingCard>
  );
}
