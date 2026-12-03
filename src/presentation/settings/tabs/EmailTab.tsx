"use client";

import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { useUnsavedChanges } from "@/presentation/common/useUnsavedChanges";
import {
  Calendar,
  Bell,
  ChevronLeft,
  Pencil,
  CreditCard,
  Users,
  AlertCircle,
  Sparkles,
  Zap,
  ArrowRight,
  Monitor,
  Smartphone,
  RotateCcw,
  Wand2,
  MessageCircleHeart,
} from "lucide-react";
import { ClinicSettingsRepositoryHttp } from "@/data/clinic-settings/ClinicSettingsRepository";
import {
  GetEmailTemplatesUseCase,
  SaveEmailTemplateUseCase,
} from "@/domain/clinic-settings/usecases/ClinicSettingsUseCases";
import {
  EMAIL_TEMPLATE_TYPES,
  EMAIL_TEMPLATE_META,
  DEFAULT_TEMPLATES,
  type EmailTemplateType,
  type EmailTemplate,
} from "@/domain/clinic-settings/entities/EmailTemplate";
import WysiwygEditor, { type WysiwygEditorApi } from "@/presentation/common/WysiwygEditor";
import { useConfirm } from "@/presentation/common/dialogs";
import { Card, Notice, StatusPill, btnClass, zs, Loading } from "@/presentation/ui/zs";

type TemplateMap = Partial<Record<EmailTemplateType, EmailTemplate>>;

const TEMPLATE_ICONS: Record<EmailTemplateType, React.ReactNode> = {
  APPOINTMENT_CONFIRMATION: <Calendar className="h-4 w-4" />,
  APPOINTMENT_REMINDER: <Bell className="h-4 w-4" />,
  APPOINTMENT_CANCELLATION: <Calendar className="h-4 w-4" />,
  PATIENT_WELCOME: <Users className="h-4 w-4" />,
  USER_WELCOME: <Users className="h-4 w-4" />,
  PAYMENT_UPDATE: <CreditCard className="h-4 w-4" />,
  PROFESSIONAL_PAYOUT: <CreditCard className="h-4 w-4" />,
  INTERNAL_ALERT: <AlertCircle className="h-4 w-4" />,
  SATISFACTION_SURVEY: <MessageCircleHeart className="h-4 w-4" />,
};


// Cada aviso como regla: que lo dispara y a quien le llega.
const FLOW: Record<EmailTemplateType, { when: string; to: string }> = {
  APPOINTMENT_CONFIRMATION: { when: "Se agenda una cita", to: "al paciente" },
  APPOINTMENT_REMINDER: { when: "Faltan 24 horas para la cita", to: "al paciente" },
  APPOINTMENT_CANCELLATION: { when: "La clínica cancela una cita", to: "al paciente" },
  PATIENT_WELCOME: { when: "Se registra un paciente nuevo", to: "al paciente" },
  USER_WELCOME: { when: "Se crea una cuenta del equipo", to: "a la persona nueva" },
  PAYMENT_UPDATE: { when: "Cambia el estado de un pago", to: "al paciente" },
  PROFESSIONAL_PAYOUT: { when: "Se cierra la liquidación del mes", to: "a cada profesional" },
  INTERNAL_ALERT: { when: "Ocurre un evento importante", to: "al equipo" },
  SATISFACTION_SURVEY: { when: "El paciente fue atendido (si aceptó comunicaciones)", to: "al paciente" },
};


const TEMPLATE_GROUPS: { label: string; types: EmailTemplateType[] }[] = [
  {
    label: "Citas",
    types: ["APPOINTMENT_CONFIRMATION", "APPOINTMENT_REMINDER", "APPOINTMENT_CANCELLATION"],
  },
  {
    label: "Pacientes",
    types: ["PATIENT_WELCOME", "SATISFACTION_SURVEY"],
  },
  {
    label: "Equipo",
    types: ["USER_WELCOME"],
  },
  {
    label: "Pagos",
    types: ["PAYMENT_UPDATE", "PROFESSIONAL_PAYOUT"],
  },
  {
    label: "Interno",
    types: ["INTERNAL_ALERT"],
  },
];

function interpolatePreview(html: string, eventType: EmailTemplateType): string {
  const meta = EMAIL_TEMPLATE_META[eventType];
  let result = html;
  for (const v of meta.variables) {
    result = result.replaceAll(`{{${v.key}}}`, `<strong>${v.example}</strong>`);
  }
  return result;
}

function interpolatePlain(text: string, eventType: EmailTemplateType): string {
  const meta = EMAIL_TEMPLATE_META[eventType];
  let result = text;
  for (const v of meta.variables) {
    result = result.replaceAll(`{{${v.key}}}`, v.example);
  }
  return result;
}

function plainTextToHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br/>");
}

function isHtmlContent(text: string): boolean {
  return /<[a-z][\s\S]*>/i.test(text);
}

export default function EmailTab() {
  const { getEmailTemplatesUseCase, saveEmailTemplateUseCase } = useMemo(() => {
    const repo = new ClinicSettingsRepositoryHttp();
    return {
      getEmailTemplatesUseCase: new GetEmailTemplatesUseCase(repo),
      saveEmailTemplateUseCase: new SaveEmailTemplateUseCase(repo),
    };
  }, []);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [templates, setTemplates] = useState<TemplateMap>({});

  const [editing, setEditing] = useState<EmailTemplateType | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [savedSnapshot, setSavedSnapshot] = useState({ subject: "", body: "" });
  const [lastField, setLastField] = useState<"subject" | "body">("body");
  const editorKeyRef = useRef(0);
  const editorApiRef = useRef<WysiwygEditorApi | null>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const confirm = useConfirm();
  const onEditorReady = useCallback((api: WysiwygEditorApi) => {
    editorApiRef.current = api;
  }, []);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const items = await getEmailTemplatesUseCase.execute();
        const map: TemplateMap = {};
        for (const t of items) map[t.eventType] = t;
        setTemplates(map);
      } catch (err) {
        setError(err instanceof Error ? err.message : "No se pudo cargar las plantillas.");
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [getEmailTemplatesUseCase]);

  useEffect(() => {
    if (!success) return;
    const id = window.setTimeout(() => setSuccess(null), 2500);
    return () => window.clearTimeout(id);
  }, [success]);

  const openEditor = useCallback(
    (eventType: EmailTemplateType) => {
      const existing = templates[eventType];
      const defaults = DEFAULT_TEMPLATES[eventType];
      const nextSubject = existing?.subject ?? defaults.subject;
      const rawBody = existing?.body ?? defaults.body;
      const nextBody = isHtmlContent(rawBody) ? rawBody : plainTextToHtml(rawBody);
      setSubject(nextSubject);
      setBody(nextBody);
      setSavedSnapshot({ subject: nextSubject, body: nextBody });
      setEditing(eventType);
      setLastField("body");
      editorKeyRef.current += 1;
    },
    [templates],
  );

  const handleToggleEnabled = useCallback(
    async (eventType: EmailTemplateType) => {
      const existing = templates[eventType];
      const defaults = DEFAULT_TEMPLATES[eventType];
      const currentEnabled = existing?.enabled ?? true;
      const newEnabled = !currentEnabled;

      setTemplates((prev) => ({
        ...prev,
        [eventType]: {
          id: existing?.id ?? "",
          eventType,
          subject: existing?.subject ?? defaults.subject,
          body: existing?.body ?? defaults.body,
          enabled: newEnabled,
        },
      }));

      try {
        const saved = await saveEmailTemplateUseCase.execute({
          eventType,
          subject: existing?.subject ?? defaults.subject,
          body: existing?.body ?? defaults.body,
          enabled: newEnabled,
        });
        setTemplates((prev) => ({ ...prev, [eventType]: saved }));
      } catch {
        setTemplates((prev) => ({
          ...prev,
          [eventType]: { ...prev[eventType]!, enabled: currentEnabled },
        }));
      }
    },
    [templates, saveEmailTemplateUseCase],
  );

  const handleSave = async () => {
    if (!editing) return;
    const currentEnabled = templates[editing]?.enabled ?? true;
    setSaving(true);
    setError(null);
    try {
      const saved = await saveEmailTemplateUseCase.execute({
        eventType: editing,
        subject,
        body,
        enabled: currentEnabled,
      });
      setTemplates((prev) => ({ ...prev, [editing]: saved }));
      setSavedSnapshot({ subject, body });
      setSuccess("Plantilla guardada.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar la plantilla.");
    } finally {
      setSaving(false);
    }
  };

  const handleResetToDefault = () => {
    if (!editing) return;
    const defaults = DEFAULT_TEMPLATES[editing];
    setSubject(defaults.subject);
    setBody(plainTextToHtml(defaults.body));
    editorKeyRef.current += 1;
  };

  useUnsavedChanges(Boolean(editing) && (subject !== savedSnapshot.subject || body !== savedSnapshot.body), "La plantilla tiene cambios sin guardar. Si sales ahora, se pierden.");

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <Loading shape="form" />
      </div>
    );
  }

  // ---------- VISTA EDITOR ----------
  if (editing) {
    const meta = EMAIL_TEMPLATE_META[editing];
    const flow = FLOW[editing];
    const dirty = subject !== savedSnapshot.subject || body !== savedSnapshot.body;

    const insertVariable = (key: string) => {
      if (lastField === "subject") {
        const input = subjectRef.current;
        const token = `{{${key}}}`;
        const start = input?.selectionStart ?? subject.length;
        const end = input?.selectionEnd ?? subject.length;
        const next = subject.slice(0, start) + token + subject.slice(end);
        setSubject(next);
        requestAnimationFrame(() => {
          input?.focus();
          input?.setSelectionRange(start + token.length, start + token.length);
        });
        return;
      }
      editorApiRef.current?.insertVariable(key);
    };

    const goBack = async () => {
      if (dirty && !(await confirm({ title: "Salir sin guardar", message: "Tienes cambios sin guardar en este correo. Si sales, se pierden.", confirmLabel: "Salir sin guardar" }))) return;
      setEditing(null);
    };

    return (
      <div className="space-y-4">
        {error && <Notice tone="err">{error}</Notice>}

        {/* Encabezado: qué correo es, cuándo se envía y acciones */}
        <div className="flex flex-wrap items-center gap-3 rounded-[24px] border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <button
            type="button"
            onClick={() => void goBack()}
            aria-label="Volver a la lista de correos"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-slate-200 text-slate-500 hover:bg-slate-50"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-display text-lg font-bold text-slate-900">{meta.label}</h3>
            <p className="truncate text-xs text-slate-500">
              Se envía {flow.to} cuando: <span className="font-medium text-slate-700">{flow.when.toLowerCase()}</span>
            </p>
          </div>
          {dirty ? <StatusPill tone="warn">Cambios sin guardar</StatusPill> : <StatusPill tone="ok">Guardado</StatusPill>}
          <button type="button" onClick={handleResetToDefault} className={btnClass("quiet", "sm")}>
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.8} />
            Usar texto original
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving || !dirty}
            className="rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-[#080b04] transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:bg-accent/45"
          >
            {saving ? "Guardando..." : "Guardar"}
          </button>
        </div>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {/* Columna izquierda: escribir */}
          <div className="flex min-w-0 flex-col gap-4">
            <section className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
              <label className="grid gap-2 text-sm text-slate-600">
                <span className="font-semibold text-slate-800">Asunto</span>
                <span className="text-xs text-slate-500">Es lo primero que ve la persona en su bandeja de entrada.</span>
                <input
                  ref={subjectRef}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  onFocus={() => setLastField("subject")}
                  placeholder="Ej: Tu hora está confirmada"
                  className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm text-slate-900 outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
                />
                {subject.includes("{{") ? (
                  <span className="text-xs text-slate-500">
                    Se leerá así: <span className="font-medium text-slate-700">{interpolatePlain(subject, editing)}</span>
                  </span>
                ) : null}
              </label>
            </section>

            <section className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-sm font-semibold text-slate-800">Mensaje</p>
              <p className="mb-3 text-xs text-slate-500">Escribe como en un documento. Usa la barra para negrita, títulos, listas o enlaces.</p>
              <WysiwygEditor
                key={editorKeyRef.current}
                content={body}
                onChange={setBody}
                variables={meta.variables}
                hideVariableBar
                onReady={onEditorReady}
                onFocus={() => setLastField("body")}
                placeholder="Escribe aquí el correo..."
              />
            </section>

            {/* Datos automáticos */}
            <section className="rounded-[24px] border border-accent/40 bg-accent/[0.06] p-5">
              <div className="flex items-center gap-2">
                <Wand2 className="h-4 w-4 text-accent-deep" strokeWidth={1.8} />
                <p className="text-sm font-semibold text-slate-800">Datos que se completan solos</p>
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Haz clic en un dato y se agrega donde está el cursor ({lastField === "subject" ? "en el asunto" : "en el mensaje"}). Al enviar, se reemplaza por el dato real de cada persona.
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {meta.variables.map((v) => (
                  <button
                    key={v.key}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => insertVariable(v.key)}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-white bg-white px-3 py-2 text-left shadow-sm transition hover:border-accent hover:shadow"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold text-slate-900">{v.label}</span>
                      <span className="block truncate text-[11.5px] text-slate-500">Ej: {v.example}</span>
                    </span>
                    <span className="shrink-0 rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent-deep">Agregar</span>
                  </button>
                ))}
              </div>
            </section>
          </div>

          {/* Columna derecha: vista previa en vivo */}
          <aside className="min-w-0 xl:sticky xl:top-4 xl:self-start">
            <section className="overflow-hidden rounded-[24px] border border-slate-200 bg-slate-50 shadow-sm">
              <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2.5">
                <p className="text-sm font-semibold text-slate-800">Así lo verá la persona</p>
                <div className="inline-flex rounded-full border border-slate-200 bg-slate-50 p-0.5" role="group" aria-label="Tamaño de la vista previa">
                  {([
                    ["desktop", Monitor, "Computador"],
                    ["mobile", Smartphone, "Celular"],
                  ] as const).map(([key, Icon, label]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={previewDevice === key}
                      onClick={() => setPreviewDevice(key)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition ${
                        previewDevice === key ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" strokeWidth={1.8} />
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex justify-center p-4">
                <div className={`w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-[max-width] duration-300 ${previewDevice === "mobile" ? "max-w-[360px]" : "max-w-full"}`}>
                  {/* Cabecera del cliente de correo */}
                  <div className="border-b border-slate-100 px-5 py-3">
                    <p className="text-[15px] font-semibold text-slate-900">{interpolatePlain(subject, editing) || "(sin asunto)"}</p>
                    <p className="mt-0.5 text-xs text-slate-500">De: tu clínica · Para: {flow.to.replace(/^a(l)? /, "")}</p>
                  </div>
                  {/* Marca de la clínica */}
                  <div className="bg-accent/10 px-5 py-3">
                    <p className="font-display text-sm font-bold text-accent-deep">{meta.variables.find((v) => v.key === "clinicName")?.example ?? "Tu clínica"}</p>
                  </div>
                  <div className="px-5 py-5">
                    <div
                      className="prose prose-sm max-w-none text-sm leading-relaxed text-slate-700 [&_p]:my-1.5"
                      dangerouslySetInnerHTML={{ __html: interpolatePreview(body, editing) }}
                    />
                  </div>
                </div>
              </div>
              <p className="border-t border-slate-200 bg-white px-4 py-2 text-[11.5px] text-slate-500">
                Los datos en <strong className="text-slate-700">negrita</strong> son de ejemplo; cada persona recibe los suyos.
              </p>
            </section>
          </aside>
        </div>
      </div>
    );
  }

  // ---------- LISTA ----------
  const totalEnabled = EMAIL_TEMPLATE_TYPES.filter(
    (t) => (templates[t]?.enabled ?? true),
  ).length;

  const recommendedInactive = (["APPOINTMENT_CONFIRMATION", "APPOINTMENT_REMINDER"] as EmailTemplateType[]).filter(
    (t) => !(templates[t]?.enabled ?? true),
  );

  return (
    <div className="space-y-6">
      {error && <Notice tone="err">{error}</Notice>}

      {recommendedInactive.length > 0 && (
        <Notice icon={Sparkles}>
          <b className="font-semibold">Activa la confirmación y el recordatorio de cita.</b> Son los que más ayudan a que los pacientes lleguen.
        </Notice>
      )}

      <Card
        title={
          <>
            Avisos automáticos <StatusPill tone="ok">{totalEnabled} de {EMAIL_TEMPLATE_TYPES.length} activos</StatusPill>
          </>
        }
      >
        <p className={`${zs.small} -mt-2 mb-5`}>Cada aviso es una regla: cuando pasa algo, se envía un correo.</p>
        <div className="flex flex-col gap-6">
          {TEMPLATE_GROUPS.map((group) => (
            <section key={group.label} aria-label={group.label}>
              <h4 className={`${zs.label} mb-2`}>{group.label}</h4>
              <ul className="flex flex-col gap-2.5">
                {group.types.map((eventType) => {
                  const meta = EMAIL_TEMPLATE_META[eventType];
                  const flow = FLOW[eventType];
                  const existing = templates[eventType];
                  const isEnabled = existing?.enabled ?? true;
                  const isCustomized = !!existing;
                  return (
                    <li
                      key={eventType}
                      className={`flex flex-wrap items-center gap-3 rounded-[20px] border p-3 transition-[opacity,border-color] lg:flex-nowrap ${
                        isEnabled ? "border-slate-200 bg-white" : "border-dashed border-slate-200 bg-slate-50 opacity-60"
                      }`}
                    >
                      {/* Disparador */}
                      <div className="flex min-w-0 flex-1 basis-56 items-center gap-2.5 rounded-2xl bg-[#e8a020]/[0.08] px-3 py-2.5">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#e8a020]/[0.16] text-[#8a5a0b]">
                          <Zap className="h-4 w-4" strokeWidth={1.8} />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[11px] font-semibold uppercase tracking-[0.1em] text-[#8a5a0b]">Cuando</span>
                          <span className="block truncate text-[14px] font-medium text-slate-900">{flow.when}</span>
                        </span>
                      </div>

                      <ArrowRight className="hidden h-5 w-5 shrink-0 text-slate-400 lg:block" strokeWidth={1.8} aria-hidden="true" />

                      {/* Accion */}
                      <div className="flex min-w-0 flex-1 basis-56 items-center gap-2.5 rounded-2xl bg-accent/[0.08] px-3 py-2.5">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-accent/20 text-accent-strong">
                          {TEMPLATE_ICONS[eventType]}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[11px] font-semibold uppercase tracking-[0.1em] text-accent-strong">
                            Enviar correo {flow.to}
                          </span>
                          <span className="block truncate text-[14px] font-medium text-slate-900">
                            {meta.label}
                            {isCustomized ? <span className="ml-1.5 text-[12px] font-normal text-accent-strong">· tu texto</span> : null}
                          </span>
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button type="button" onClick={() => openEditor(eventType)} className={btnClass("quiet", "sm")}>
                          <Pencil className="h-3.5 w-3.5" strokeWidth={1.8} />
                          Mensaje
                        </button>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isEnabled}
                          aria-label={`${isEnabled ? "Desactivar" : "Activar"}: ${meta.label}`}
                          onClick={() => void handleToggleEnabled(eventType)}
                          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${isEnabled ? "bg-accent" : "bg-slate-300"}`}
                        >
                          <span className={`absolute left-1 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${isEnabled ? "translate-x-5" : ""}`} />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </Card>

      {success && (
        <div className="animate-fade-in fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-5 py-3 text-sm font-medium text-white shadow-xl">
          {success}
        </div>
      )}
    </div>
  );
}
