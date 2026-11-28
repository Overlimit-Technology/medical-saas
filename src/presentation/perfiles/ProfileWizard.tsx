"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Eye, EyeOff, Info, ShieldAlert } from "lucide-react";
import { Button, Field, Input, Select, SidePanel, Stepper, cn, type Step } from "@/presentation/ui";
import { USER_PERMISSIONS, type UserPermission } from "@/lib/permissions";
import {
  BASE_ROLE_LABEL,
  CLINICAL_DENIED_NOTICE,
  CLINICAL_GRANTED_NOTICE,
  HOME_VARIANTS,
  PERMISSION_HELP,
  accessibleModules,
  enforceLegalMinimum,
  previewMenu,
  proposeProfile,
  type BaseRole,
  type HomeVariant,
  type WizardAnswers,
} from "@/lib/profiles";
import { iconFor } from "@/presentation/shell/icons";
import { NAV_MODULES } from "@/lib/navigation";

export type ProfileDraft = {
  id?: string;
  name: string;
  description: string;
  baseRole: BaseRole;
  permissions: UserPermission[];
  homeVariant: HomeVariant;
  hiddenModules: string[];
  template: string | null;
  answers: WizardAnswers | null;
};

const EMPTY: WizardAnswers = { name: "", atiende: false, clinica: false, pacientes: "no", dinero: "no", equipo: false };

const STEPS: Step[] = [
  { key: "cargo", label: "Cargo" },
  { key: "atiende", label: "Atiende" },
  { key: "clinica", label: "Información clínica" },
  { key: "pacientes", label: "Pacientes" },
  { key: "dinero", label: "Dinero" },
  { key: "equipo", label: "Equipo" },
  { key: "vista", label: "Vista previa" },
];

function Options<T extends string | boolean>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; title: string; detail?: string }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-col gap-2">
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(o.value)}
            className={cn(
              "flex min-h-[56px] items-start gap-3 rounded-2xl border px-4 py-3 text-left transition-colors",
              selected ? "border-accent-strong bg-accent-soft" : "border-line bg-surface hover:bg-surface-2",
            )}
          >
            <span className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2", selected ? "border-accent-strong" : "border-ink-3/60")}>
              {selected ? <span className="h-2.5 w-2.5 rounded-full bg-accent-strong" /> : null}
            </span>
            <span>
              <span className="block font-medium text-ink">{o.title}</span>
              {o.detail ? <span className="mt-0.5 block text-sm text-ink-2">{o.detail}</span> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Asistente de perfiles (sesión 8): 6 preguntas simples → propuesta de permisos, Inicio y menú →
 * vista previa "así verá Zensya esta persona", todo editable antes de guardar.
 * Con `initial` (editar o plantilla) parte directo en la vista previa.
 */
export default function ProfileWizard({
  open,
  initial,
  saving,
  error,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: ProfileDraft | null;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (draft: ProfileDraft) => void;
}) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<WizardAnswers>(EMPTY);
  const [draft, setDraft] = useState<ProfileDraft | null>(null);

  useEffect(() => {
    if (!open) return;
    if (initial) {
      setAnswers(initial.answers ?? { ...EMPTY, name: initial.name });
      setDraft(initial);
      setStep(STEPS.length - 1);
    } else {
      setAnswers(EMPTY);
      setDraft(null);
      setStep(0);
    }
  }, [open, initial]);

  const set = <K extends keyof WizardAnswers>(k: K, v: WizardAnswers[K]) => setAnswers((a) => ({ ...a, [k]: v }));

  const goNext = () => {
    if (step === STEPS.length - 2) {
      // Al llegar a la vista previa se arma la propuesta (si ya había una editada, se rehace con las respuestas).
      const p = proposeProfile(answers);
      setDraft((d) => ({
        id: d?.id ?? initial?.id,
        name: answers.name.trim(),
        description: d?.description ?? "",
        baseRole: p.baseRole,
        permissions: p.permissions,
        homeVariant: p.homeVariant,
        hiddenModules: [],
        template: d?.template ?? initial?.template ?? null,
        answers,
      }));
    }
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const canNext = step === 0 ? answers.name.trim().length > 0 : true;
  const preview = step === STEPS.length - 1 && draft;

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      title={initial?.id ? `Editar perfil · ${initial.name}` : "Nuevo perfil"}
      description="Responde con lo que hace la persona en su día. Al final ves cómo le quedará Zensya y puedes cambiar todo."
      width={760}
      footer={
        <>
          <Button variant="ghost" icon={ArrowLeft} disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>Atrás</Button>
          {preview ? (
            <Button loading={saving} disabled={!draft.name.trim()} onClick={() => onSave(draft)}>{initial?.id ? "Guardar cambios" : "Crear perfil"}</Button>
          ) : (
            <Button iconRight={ArrowRight} disabled={!canNext} onClick={goNext}>Siguiente</Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <Stepper steps={STEPS} current={step} onStepClick={(i) => (i < step ? setStep(i) : undefined)} />

        {step === 0 ? (
          <Field label="¿Cómo se llama el cargo?" hint="Así aparecerá en el equipo y en la barra lateral de la persona.">
            <Input autoFocus value={answers.name} onChange={(e) => set("name", e.target.value)} placeholder="Ej.: Contador, Recepción, Coordinador clínico" onKeyDown={(e) => e.key === "Enter" && canNext && goNext()} />
          </Field>
        ) : null}
        {step === 1 ? (
          <Field label="¿Atiende pacientes en consulta?">
            <Options
              label="¿Atiende pacientes en consulta?"
              value={answers.atiende}
              onChange={(v) => setAnswers((a) => ({ ...a, atiende: v, clinica: v ? true : a.clinica }))}
              options={[
                { value: true, title: "Sí, es profesional de salud", detail: "Tiene su agenda, atiende y escribe fichas clínicas." },
                { value: false, title: "No", detail: "Trabaja en la clínica pero no atiende pacientes." },
              ]}
            />
          </Field>
        ) : null}
        {step === 2 ? (
          <Field label="¿Necesita ver información clínica de los pacientes?" hint="Fichas, diagnósticos, imágenes, evoluciones.">
            <div className="flex flex-col gap-3">
              <Options
                label="¿Necesita ver información clínica?"
                value={answers.clinica}
                onChange={(v) => set("clinica", v)}
                options={[
                  { value: false, title: "No", detail: "Lo más común para cargos administrativos." },
                  { value: true, title: "Sí" },
                ]}
              />
              {answers.clinica ? (
                <p className={cn("flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-sm", answers.atiende ? "bg-accent-soft text-ink" : "border border-warning/30 bg-warning-soft text-warning")}>
                  {answers.atiende ? <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent-strong" aria-hidden /> : <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
                  {answers.atiende ? CLINICAL_GRANTED_NOTICE : CLINICAL_DENIED_NOTICE}
                </p>
              ) : null}
            </div>
          </Field>
        ) : null}
        {step === 3 ? (
          <Field label="¿Habla con pacientes?">
            <Options
              label="¿Habla con pacientes?"
              value={answers.pacientes}
              onChange={(v) => set("pacientes", v)}
              options={[
                { value: "no", title: "No" },
                { value: "recepcion", title: "Sí: agenda, recibe y llama", detail: "Agenda, pacientes y confirmaciones." },
                { value: "redes", title: "Sí: por WhatsApp, Instagram o Messenger", detail: "Mensajes e interesados." },
                { value: "ambas", title: "Las dos cosas" },
              ]}
            />
          </Field>
        ) : null}
        {step === 4 ? (
          <Field label="¿Maneja dinero?">
            <Options
              label="¿Maneja dinero?"
              value={answers.dinero}
              onChange={(v) => set("dinero", v)}
              options={[
                { value: "no", title: "No" },
                { value: "caja", title: "Cobra y cierra la caja" },
                { value: "finanzas", title: "Además ve reportes y prepara las liquidaciones", detail: "Pagos a profesionales, boletas y exportaciones." },
              ]}
            />
          </Field>
        ) : null}
        {step === 5 ? (
          <Field label="¿Administra al equipo?" hint="Ver al equipo y responder solicitudes de vacaciones. Dar permisos o eliminar personas sigue siendo solo del Administrador.">
            <Options
              label="¿Administra al equipo?"
              value={answers.equipo}
              onChange={(v) => set("equipo", v)}
              options={[
                { value: false, title: "No" },
                { value: true, title: "Sí" },
              ]}
            />
          </Field>
        ) : null}

        {preview ? <Preview draft={draft} onChange={setDraft} /> : null}
        {error ? <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p> : null}
      </div>
    </SidePanel>
  );
}

function Preview({ draft, onChange }: { draft: ProfileDraft; onChange: (d: ProfileDraft) => void }) {
  const menu = useMemo(() => previewMenu(draft), [draft]);
  const accessible = useMemo(() => accessibleModules(draft), [draft]);
  const clinical = draft.permissions.includes("CLINICAL_VISITS");
  const update = (patch: Partial<ProfileDraft>) => {
    const next = { ...draft, ...patch };
    next.permissions = enforceLegalMinimum(next.baseRole, next.permissions);
    onChange(next);
  };
  const togglePerm = (p: UserPermission) =>
    update({ permissions: draft.permissions.includes(p) ? draft.permissions.filter((x) => x !== p) : [...draft.permissions, p] });
  const toggleHidden = (k: string) =>
    update({ hiddenModules: draft.hiddenModules.includes(k) ? draft.hiddenModules.filter((x) => x !== k) : [...draft.hiddenModules, k] });

  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_230px]">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre del cargo" required>
            <Input value={draft.name} onChange={(e) => update({ name: e.target.value })} />
          </Field>
          <Field label="Tipo de cuenta">
            <Select
              value={draft.baseRole}
              onChange={(v) => update({ baseRole: v as BaseRole })}
              ariaLabel="Tipo de cuenta"
              options={(Object.keys(BASE_ROLE_LABEL) as BaseRole[]).map((k) => ({ value: k, label: BASE_ROLE_LABEL[k] }))}
            />
          </Field>
        </div>
        <Field label="Inicio que verá" hint={HOME_VARIANTS[draft.homeVariant].description}>
          <Select
            value={draft.homeVariant}
            onChange={(v) => update({ homeVariant: v as HomeVariant })}
            ariaLabel="Inicio"
            options={(Object.keys(HOME_VARIANTS) as HomeVariant[]).map((k) => ({ value: k, label: HOME_VARIANTS[k].label }))}
          />
        </Field>
        {draft.baseRole !== "DOCTOR" ? (
          <p className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-sm text-warning">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            Sin ficha clínica: solo un Profesional de salud puede tenerla (Ley 20.584).
          </p>
        ) : clinical ? (
          <p className="flex items-start gap-2 rounded-xl bg-accent-soft px-3.5 py-2.5 text-sm text-ink">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent-strong" aria-hidden />
            {CLINICAL_GRANTED_NOTICE}
          </p>
        ) : null}
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-ink">Qué puede hacer</legend>
          <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line">
            {USER_PERMISSIONS.map(({ key, label }) => {
              const locked = key === "CLINICAL_VISITS" && draft.baseRole !== "DOCTOR";
              const checked = draft.permissions.includes(key);
              return (
                <li key={key}>
                  <label className={cn("flex items-start gap-3 px-4 py-2.5 text-sm", locked ? "opacity-60" : "cursor-pointer hover:bg-surface-2")}>
                    <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--rd-accent-strong))]" checked={checked} disabled={locked} onChange={() => togglePerm(key)} />
                    <span>
                      <span className="block font-medium text-ink">{label}{key === "CLINICAL_VISITS" ? " · dato clínico" : ""}</span>
                      <span className="block text-ink-2">{PERMISSION_HELP[key]}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
      </div>

      {/* Así verá Zensya esta persona */}
      <aside aria-label="Vista previa" className="flex min-w-0 flex-col gap-3 md:sticky md:top-0 md:self-start">
        <p className="text-sm font-semibold text-ink">Así verá Zensya</p>
        <div className="rounded-2xl border border-line bg-canvas p-3 shadow-card">
          <div className="mb-2 flex items-center gap-2 px-1">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent text-xs font-bold text-on-accent">Z</span>
            <span className="truncate text-sm font-semibold text-ink">{draft.name || "Cargo"}</span>
          </div>
          <ul className="flex flex-col gap-0.5">
            {menu.map((m) => {
              const Icon = iconFor(NAV_MODULES.find((x) => x.key === m.key)?.icon ?? "Home");
              return (
                <li key={m.key} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-ink">
                  <Icon className="h-4 w-4 text-ink-3" aria-hidden />
                  {m.label}
                </li>
              );
            })}
          </ul>
          <div className="mt-3 rounded-xl bg-surface px-3 py-2 text-xs text-ink-2">
            <strong className="text-ink">Inicio · {HOME_VARIANTS[draft.homeVariant].label}.</strong> {HOME_VARIANTS[draft.homeVariant].description}
          </div>
        </div>
        {accessible.length > 1 ? (
          <div>
            <p className="mb-1 text-xs text-ink-2">Ocultar del menú (sigue teniendo el permiso):</p>
            <ul className="flex flex-wrap gap-1.5">
              {accessible.filter((m) => m.key !== "inicio" && m.key !== "crmInicio").map((m) => {
                const hidden = draft.hiddenModules.includes(m.key);
                return (
                  <li key={m.key}>
                    <button
                      type="button"
                      aria-pressed={hidden}
                      onClick={() => toggleHidden(m.key)}
                      className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs", hidden ? "border-line text-ink-3 line-through" : "border-line text-ink hover:bg-surface-2")}
                    >
                      {hidden ? <EyeOff className="h-3 w-3" aria-hidden /> : <Eye className="h-3 w-3" aria-hidden />}
                      {m.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </aside>
    </div>
  );
}
