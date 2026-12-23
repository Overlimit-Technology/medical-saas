"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, Eye, History, Pencil, Plus, Trash2, Zap } from "lucide-react";
import { Badge, Button, Chip, Field, Input, Select, SidePanel, cn } from "@/presentation/ui";
import { Loading, Notice, PageHead } from "@/presentation/ui/zs";
import ReadyRules, { RuleSwitch } from "./ReadyRules";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import {
  ACTION_LABEL,
  ASSIGN_LABEL,
  defaultTaskTitle,
  describeAutomation,
  MESSAGE_TEMPLATES,
  TEMPLATES_FOR,
  CONSENT_TRIGGERS,
  TRIGGERS,
  type AutomationAction,
  type AutomationAssign,
  type AutomationConfig,
  type AutomationTemplate,
  type AutomationTrigger,
} from "@/lib/automations/appointmentAutomations";

/**
 * Tareas › «Tareas que se crean solas» (antes «Reglas automáticas» y «Automatizaciones de citas»): las que trae
 * Zensya y las que arma la clínica completando una frase, con su registro. Solo administración.
 */
type Rule = {
  id: string;
  name: string;
  enabled: boolean;
  trigger: AutomationTrigger;
  offsetHours: number;
  action: AutomationAction;
  config: AutomationConfig;
  summary: string;
  runs30d: Record<string, number>;
};
type Run = { id: string; status: string; detail: string | null; createdAt: string; taskId: string | null; appointmentId: string | null; appointment: { startAt: string; patient: string } | null };
type Preview = { days: number; count: number; capped: boolean; summary: string; sample: Array<{ patient: string; startAt: string; professional: string }>; example: string | null };
type Draft = { id?: string; name: string; trigger: AutomationTrigger; offsetHours: string; action: AutomationAction; title: string; assign: AutomationAssign; dueHours: string; template: AutomationTemplate | ""; roles: Array<"ADMIN" | "SECRETARY" | "DOCTOR"> };

/** «se agenda una cita»: el caso, para leerlo después de «Cuando». */
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const sentenceOf = (d: Draft) => {
  const b = toBody(d);
  return describeAutomation({ trigger: b.trigger, offsetHours: b.offsetHours, action: b.action, config: b.config });
};

const EMPTY: Draft = { name: "", trigger: "unconfirmed_before", offsetHours: "24", action: "task", title: "", assign: "SECRETARY", dueHours: "2", template: "", roles: ["SECRETARY"] };
const RUN_STATUS: Record<string, { label: string; tone: "success" | "neutral" | "danger" | "accent" }> = {
  DONE: { label: "Hecha", tone: "success" },
  SKIPPED: { label: "Omitida", tone: "neutral" },
  FAILED: { label: "Con error", tone: "danger" },
  RUNNING: { label: "En curso", tone: "accent" },
};
const when = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json" } });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.ok) throw new Error(j?.error ?? "No se pudo guardar.");
  return j;
}

/** Lo que se manda al servidor al guardar o pedir la vista previa. */
function toBody(draft: Draft) {
  const t = TRIGGERS[draft.trigger];
  const config: AutomationConfig =
    draft.action === "task"
      ? { title: draft.title.trim() || undefined, assign: draft.assign, dueHours: Number(draft.dueHours) || 0 }
      : draft.action === "message"
        ? { template: (draft.template || undefined) as AutomationTemplate | undefined }
        : draft.action === "consent"
          ? {}
          : { roles: draft.roles };
  const body = { trigger: draft.trigger, offsetHours: t.offset ? Number(draft.offsetHours) || 0 : 0, action: draft.action, config };
  // El nombre es opcional: sin uno, se llama como su frase.
  return { ...body, name: (draft.name.trim() || describeAutomation(body).replace(/\.$/, "")).slice(0, 120) };
}

function toDraft(r: Rule): Draft {
  return {
    id: r.id,
    name: r.name,
    trigger: r.trigger,
    offsetHours: String(r.offsetHours),
    action: r.action,
    title: r.config.title ?? "",
    assign: r.config.assign ?? "SECRETARY",
    dueHours: String(r.config.dueHours ?? 2),
    template: r.config.template ?? "",
    roles: r.config.roles ?? ["SECRETARY"],
  };
}

export default function AppointmentAutomations() {
  const toast = useToast();
  const confirm = useConfirm();
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [draft, setDraftState] = useState<Draft | null>(null);
  const [preview, setPreview] = useState<{ data: Preview | null; error: string | null; loading: boolean } | null>(null);
  // Cualquier cambio en la regla deja vieja la vista previa.
  const setDraft = (d: Draft | null) => {
    setDraftState(d);
    setPreview(null);
  };
  const [log, setLog] = useState<{ rule: Rule; runs: Run[] | null } | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setRules((await call("/api/automations")).items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (r: Rule) => {
    setBusy(r.id);
    try {
      await call(`/api/automations/${r.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !r.enabled }) });
      toast({ tone: "success", message: r.enabled ? `«${r.name}» quedó apagada.` : `«${r.name}» quedó encendida: cuenta desde ahora.` });
      await load();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo guardar." });
    } finally {
      setBusy(null);
    }
  };

  const remove = async (r: Rule) => {
    const yes = await confirm({ title: `¿Borrar «${r.name}»?`, message: "Deja de crear tareas y se borra su registro. Las tareas que ya creó se quedan.", confirmLabel: "Borrar", tone: "danger" });
    if (!yes) return;
    try {
      await call(`/api/automations/${r.id}`, { method: "DELETE" });
      toast({ tone: "success", message: "Borrada." });
      await load();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo borrar." });
    }
  };

  const openLog = async (r: Rule) => {
    setLog({ rule: r, runs: null });
    try {
      const j = await call(`/api/automations/${r.id}/runs`);
      setLog({ rule: r, runs: j.items });
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo cargar el registro." });
      setLog(null);
    }
  };

  const runPreview = async () => {
    if (!draft) return;
    setPreview({ data: null, error: null, loading: true });
    try {
      const j = await call("/api/automations/preview", { method: "POST", body: JSON.stringify(toBody(draft)) });
      setPreview({ data: j.preview, error: null, loading: false });
    } catch (e) {
      setPreview({ data: null, error: e instanceof Error ? e.message : "No se pudo calcular la vista previa.", loading: false });
    }
  };

  const save = async () => {
    if (!draft) return;
    const body = toBody(draft);
    setBusy("save");
    try {
      if (draft.id) await call(`/api/automations/${draft.id}`, { method: "PATCH", body: JSON.stringify(body) });
      else await call("/api/automations", { method: "POST", body: JSON.stringify(body) });
      toast({ tone: "success", message: draft.id ? "Guardada." : "Creada y encendida." });
      setDraft(null);
      await load();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo guardar." });
    } finally {
      setBusy(null);
    }
  };

  const templates = draft ? TEMPLATES_FOR[draft.trigger] ?? [] : [];
  const trig = draft ? TRIGGERS[draft.trigger] : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHead
        back={
          <Link href="/tareas" aria-label="Volver a Tareas" className="mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-2 hover:text-ink">
            <ChevronLeft className="h-4 w-4" />
          </Link>
        }
        tag="Tareas"
        title="Tareas que se"
        accent="crean solas"
        lead="Zensya anota los pendientes por ti y los cierra cuando se resuelven. Enciende las que te sirvan o arma la tuya."
      />

      {error ? <Notice tone="err">{error}</Notice> : null}
      {!rules && !error ? <Loading /> : null}

      <section className="flex flex-col gap-3" aria-labelledby="listas-para-usar">
        <h2 id="listas-para-usar" className="font-display text-lg font-bold text-ink">Listas para usar</h2>
        <ReadyRules />
      </section>

      {rules ? (
        <section className="flex flex-col gap-3" aria-labelledby="las-tuyas">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="las-tuyas" className="font-display text-lg font-bold text-ink">Las de tu clínica</h2>
              <p className="text-sm text-ink-2">{rules.length ? "Pueden crear una tarea, escribirle al paciente o avisar al equipo. Actúan una vez por cita." : "Todavía no hay. Arma una completando una frase: cuando pase esto, haz esto."}</p>
            </div>
            <Button icon={Plus} onClick={() => setDraft({ ...EMPTY })}>Crear la mía</Button>
          </div>
          {rules.map((r) => (
            <article key={r.id} className={cn("rounded-2xl border border-line bg-surface p-4", !r.enabled && "opacity-70")}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-start gap-2 text-[15px] font-medium text-ink">
                    <Zap className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
                    {r.summary}
                  </p>
                  {r.name !== r.summary.replace(/\.$/, "").slice(0, 120) ? <p className="mt-0.5 text-sm text-ink-2">{r.name}</p> : null}
                  <p className="mt-1 text-xs text-ink-3">
                    Últimos 30 días: {r.runs30d.DONE === 1 ? "actuó 1 vez" : `actuó ${r.runs30d.DONE ?? 0} veces`}
                    {r.runs30d.SKIPPED ? ` · ${r.runs30d.SKIPPED} omitidas` : ""}
                    {r.runs30d.FAILED ? <span className="text-danger"> · {r.runs30d.FAILED} con error</span> : null}
                  </p>
                </div>
                <RuleSwitch on={r.enabled} busy={busy === r.id} label={r.enabled ? `Apagar ${r.name}` : `Encender ${r.name}`} onClick={() => void toggle(r)} />
              </div>
              <div className="mt-3 flex flex-wrap gap-1">
                <Button size="sm" variant="ghost" icon={History} onClick={() => void openLog(r)}>Qué ha hecho</Button>
                <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setDraft(toDraft(r))}>Editar</Button>
                <Button size="sm" variant="ghost" icon={Trash2} onClick={() => void remove(r)}>Borrar</Button>
              </div>
            </article>
          ))}
        </section>
      ) : null}

      <SidePanel
        open={draft !== null}
        onClose={() => setDraft(null)}
        title={draft?.id ? "Editar" : "Crear la mía"}
        description="Completa la frase. Cuenta desde que la guardas: no toca citas pasadas."
        footer={
          <div className="flex gap-2">
            <Button onClick={() => void save()} loading={busy === "save"}>{draft?.id ? "Guardar" : "Crear y encender"}</Button>
            <Button variant="ghost" onClick={() => setDraft(null)}>Cancelar</Button>
          </div>
        }
      >
        {draft && trig ? (
          <div className="flex flex-col gap-4">
            <p className="rounded-2xl bg-accent-soft px-4 py-3 font-display text-[15px] font-semibold leading-snug text-ink" aria-live="polite">{sentenceOf(draft)}</p>
            <Field label="Cuando…" hint={trig.hint}>
              <Select
                value={draft.trigger}
                onChange={(v) => {
                  const t = v as AutomationTrigger;
                  const allowed = TEMPLATES_FOR[t] ?? [];
                  setDraft({ ...draft, trigger: t, offsetHours: TRIGGERS[t].offset ? draft.offsetHours || "24" : "0", template: allowed[0] ?? "", action: (draft.action === "message" && !allowed.length) || (draft.action === "consent" && !CONSENT_TRIGGERS.includes(t)) ? "task" : draft.action });
                }}
                options={(Object.keys(TRIGGERS) as AutomationTrigger[]).map((k) => ({ value: k, label: lower(TRIGGERS[k].label) }))}
              />
            </Field>
            {trig.offset ? (
              <Field label={`Cuántas ${trig.offsetLabel}`} hint={draft.offsetHours && Number(draft.offsetHours) >= 24 ? `${Math.round((Number(draft.offsetHours) / 24) * 10) / 10} días`.replace(".", ",").replace(/^1 días$/, "1 día") : undefined}>
                <Input type="number" min={trig.offset === "before" ? 1 : 0} max={720} value={draft.offsetHours} onChange={(e) => setDraft({ ...draft, offsetHours: e.target.value })} />
              </Field>
            ) : null}
            <Field label="…entonces">
              <Select
                value={draft.action}
                onChange={(v) => setDraft({ ...draft, action: v as AutomationAction, template: draft.template || (templates[0] ?? "") })}
                options={(Object.keys(ACTION_LABEL) as AutomationAction[])
                  .filter((a) => a !== "message" || templates.length > 0)
                  .filter((a) => a !== "consent" || CONSENT_TRIGGERS.includes(draft.trigger))
                  .map((a) => ({ value: a, label: lower(ACTION_LABEL[a]) }))}
              />
            </Field>
            {draft.action === "task" ? (
              <>
                <Field label="Texto de la tarea" optional hint="Puedes usar {paciente}, {fecha}, {hora} y {profesional}.">
                  <Input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} maxLength={160} placeholder={defaultTaskTitle(draft.trigger)} />
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="…para">
                    <Select value={draft.assign} onChange={(v) => setDraft({ ...draft, assign: v as AutomationAssign })} options={(Object.keys(ASSIGN_LABEL) as AutomationAssign[]).map((k) => ({ value: k, label: ASSIGN_LABEL[k] }))} />
                  </Field>
                  <Field label="Horas para hacerla">
                    <Input type="number" min={0} max={720} value={draft.dueHours} onChange={(e) => setDraft({ ...draft, dueHours: e.target.value })} />
                  </Field>
                </div>
              </>
            ) : null}
            {draft.action === "message" ? (
              <Field label="Mensaje" hint="Sale por WhatsApp o correo según el paciente; respeta el consentimiento y las horas de silencio.">
                <Select value={draft.template} onChange={(v) => setDraft({ ...draft, template: v as AutomationTemplate })} options={templates.map((k) => ({ value: k, label: MESSAGE_TEMPLATES[k] }))} placeholder="Elige" />
              </Field>
            ) : null}
            {draft.action === "consent" ? (
              <p className="rounded-xl bg-surface-2 px-3 py-2.5 text-sm text-ink-2">
                Envía por WhatsApp o correo el enlace para firmar los consentimientos que pide la cita (según los tratamientos de su plan y el tipo de atención, en Plantillas › Consentimiento). Se omiten los ya firmados o enviados. Si el paciente no tiene canal, el enlace queda en la cita para copiarlo.
              </p>
            ) : null}
            {draft.action === "alert" ? (
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-ink">…a</legend>
                <div className="flex flex-wrap gap-2">
                  {(["SECRETARY", "ADMIN", "DOCTOR"] as const).map((role) => (
                    <Chip
                      key={role}
                      label={role === "SECRETARY" ? "Recepción" : role === "ADMIN" ? "Administración" : "El profesional de la cita"}
                      selected={draft.roles.includes(role)}
                      onClick={() => setDraft({ ...draft, roles: draft.roles.includes(role) ? draft.roles.filter((x) => x !== role) : [...draft.roles, role] })}
                    />
                  ))}
                </div>
                <p className="mt-1.5 text-xs text-ink-3">El aviso lleva el nombre corto del paciente, la hora y el profesional: nada clínico.</p>
              </fieldset>
            ) : null}
            <Field label="Nombre corto" optional hint="Solo para reconocerla en la lista.">
              <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={120} placeholder="Ej.: Llamar a quien no confirma" />
            </Field>
            <section className="rounded-xl border border-line bg-surface-2/40 p-3" aria-live="polite">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-ink">Pruébala</p>
                <Button size="sm" variant="ghost" icon={Eye} loading={preview?.loading} onClick={() => void runPreview()}>
                  {preview?.data ? "Volver a calcular" : "Ver con qué citas habría actuado"}
                </Button>
              </div>
              {!preview ? <p className="mt-1 text-xs text-ink-3">Revisa los últimos 7 días sin guardar ni mandar nada.</p> : null}
              {preview?.error ? <p className="mt-1 text-sm text-danger">{preview.error}</p> : null}
              {preview?.data ? (
                <div className="mt-2 flex flex-col gap-2 text-sm">
                  <p className="text-ink-2">
                    {preview.data.count === 0
                      ? `En los últimos ${preview.data.days} días no se habría activado con ninguna cita.`
                      : `En los últimos ${preview.data.days} días se habría activado con ${preview.data.capped ? "más de " : ""}${preview.data.count} ${preview.data.count === 1 ? "cita" : "citas"}.`}
                  </p>
                  {preview.data.sample.length ? (
                    <ul className="flex flex-col gap-0.5 text-xs text-ink-2">
                      {preview.data.sample.map((x, i) => (
                        <li key={i}>
                          {x.patient} · {when(x.startAt)} · {x.professional}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {preview.data.example ? <p className="rounded-lg bg-surface px-2.5 py-1.5 text-xs text-ink">{preview.data.example}</p> : null}
                  <p className="text-xs text-ink-3">Al encenderla cuenta desde ese momento: estas citas pasadas no se tocan.</p>
                </div>
              ) : null}
            </section>
          </div>
        ) : null}
      </SidePanel>

      <SidePanel open={log !== null} onClose={() => setLog(null)} title={log ? `Qué ha hecho · ${log.rule.name}` : ""} description={log?.rule.summary}>
        {log && !log.runs ? <Loading /> : null}
        {log?.runs && log.runs.length === 0 ? <p className="text-sm text-ink-2">Todavía no ha actuado. Cuenta desde que se encendió.</p> : null}
        {log?.runs?.length ? (
          <ul className="flex flex-col divide-y divide-line">
            {log.runs.map((run) => {
              const st = RUN_STATUS[run.status] ?? { label: run.status, tone: "neutral" as const };
              return (
                <li key={run.id} className="py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-ink">{run.appointment ? `${run.appointment.patient} · cita ${when(run.appointment.startAt)}` : "Cita borrada"}</p>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>
                  <p className="text-xs text-ink-2">{run.detail ?? ""}</p>
                  <p className="text-xs text-ink-3">{when(run.createdAt)}</p>
                </li>
              );
            })}
          </ul>
        ) : null}
      </SidePanel>
    </div>
  );
}
