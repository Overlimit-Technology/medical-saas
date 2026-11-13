"use client";

import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import {
  Mail,
  Calendar,
  Bell,
  ChevronLeft,
  ChevronRight,
  Eye,
  Pencil,
  ToggleLeft,
  ToggleRight,
  CreditCard,
  Users,
  AlertCircle,
  Sparkles,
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
import WysiwygEditor from "@/presentation/common/WysiwygEditor";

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
};

const TEMPLATE_COLORS: Record<EmailTemplateType, string> = {
  APPOINTMENT_CONFIRMATION: "bg-success-soft text-success",
  APPOINTMENT_REMINDER: "bg-warning-soft text-warning",
  APPOINTMENT_CANCELLATION: "bg-danger-soft text-danger",
  PATIENT_WELCOME: "bg-accent-soft text-accent-strong",
  USER_WELCOME: "bg-accent-soft text-accent-strong",
  PAYMENT_UPDATE: "bg-accent-soft text-accent-strong",
  PROFESSIONAL_PAYOUT: "bg-accent-soft text-accent-strong",
  INTERNAL_ALERT: "bg-surface-2 text-ink-2",
};

const RECOMMENDED = new Set<EmailTemplateType>([
  "APPOINTMENT_CONFIRMATION",
  "APPOINTMENT_REMINDER",
]);

const TEMPLATE_GROUPS: { label: string; types: EmailTemplateType[] }[] = [
  {
    label: "Citas",
    types: ["APPOINTMENT_CONFIRMATION", "APPOINTMENT_REMINDER", "APPOINTMENT_CANCELLATION"],
  },
  {
    label: "Pacientes",
    types: ["PATIENT_WELCOME"],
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
  const [previewMode, setPreviewMode] = useState(false);
  const editorKeyRef = useRef(0);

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
      setSubject(existing?.subject ?? defaults.subject);
      const rawBody = existing?.body ?? defaults.body;
      setBody(isHtmlContent(rawBody) ? rawBody : plainTextToHtml(rawBody));
      setEditing(eventType);
      setPreviewMode(false);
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

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-line bg-surface p-12">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-accent border-t-[#19b3bc]" />
      </div>
    );
  }

  // ---------- VISTA EDITOR ----------
  if (editing) {
    const meta = EMAIL_TEMPLATE_META[editing];

    return (
      <div className="space-y-4">
        {error && (
          <div className="rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
            {error}
          </div>
        )}

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setEditing(null)}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-line text-ink-2 hover:bg-surface-2"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="flex-1">
            <h3 className="text-base font-semibold text-ink">{meta.label}</h3>
            <p className="text-xs text-ink-2">{meta.description}</p>
          </div>
          <button
            type="button"
            onClick={() => setPreviewMode((v) => !v)}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-all ${
              previewMode
                ? "border-accent bg-accent text-accent-strong"
                : "border-line text-ink-2 hover:bg-surface-2"
            }`}
          >
            {previewMode ? <Pencil className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {previewMode ? "Editar" : "Vista previa"}
          </button>
        </div>

        {previewMode ? (
          /* Preview en frame de email simulado */
          <section className="overflow-hidden rounded-[28px] border border-line bg-surface shadow-sm">
            {/* Header simulado de cliente de email */}
            <div className="border-b border-line bg-surface-2 px-6 py-3">
              <div className="flex items-center gap-2 text-xs text-ink-3">
                <span className="font-medium text-ink-2">De:</span>
                <span>noreply@tuclínica.cl</span>
              </div>
              <div className="mt-1 flex items-center gap-2 text-xs text-ink-3">
                <span className="font-medium text-ink-2">Para:</span>
                <span>paciente@email.com</span>
              </div>
              <div className="mt-1.5 text-sm font-semibold text-ink">
                {interpolatePlain(subject, editing)}
              </div>
            </div>
            {/* Cuerpo del email */}
            <div className="px-6 py-6">
              <div
                className="prose prose-sm max-w-none text-sm leading-relaxed text-ink"
                dangerouslySetInnerHTML={{ __html: interpolatePreview(body, editing) }}
              />
            </div>
          </section>
        ) : (
          <>
            <section className="rounded-[28px] border border-line bg-surface p-6 shadow-sm">
              <label className="grid gap-2 text-sm text-ink-2">
                <span className="font-medium">Asunto del email</span>
                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Asunto del email"
                  className="w-full rounded-2xl border border-line px-4 py-3 text-sm text-ink outline-none focus:border-ink-3"
                />
              </label>
            </section>

            <section className="rounded-[28px] border border-line bg-surface p-6 shadow-sm">
              <p className="mb-3 text-sm font-medium text-ink-2">Mensaje</p>
              <WysiwygEditor
                key={editorKeyRef.current}
                content={body}
                onChange={setBody}
                variables={meta.variables}
              />
            </section>
          </>
        )}

        <div className="flex items-center justify-between rounded-2xl border border-line bg-surface-2 px-4 py-3">
          <button
            type="button"
            onClick={handleResetToDefault}
            className="text-xs text-ink-2 hover:text-ink"
          >
            Restaurar predeterminado
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-2xl bg-accent px-5 py-3 text-sm font-medium text-on-accent transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:bg-accent"
          >
            {saving ? "Guardando..." : "Guardar"}
          </button>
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
    <div className="space-y-4">
      {error && (
        <div className="rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
          {error}
        </div>
      )}

      {/* Banner recomendado — solo si los emails clave están desactivados */}
      {recommendedInactive.length > 0 && (
        <div className="flex items-start gap-3 rounded-2xl border border-warning/30 bg-warning-soft px-5 py-4">
          <Sparkles className="mt-0.5 h-4 w-4 flex-shrink-0 text-warning" />
          <div>
            <p className="text-sm font-medium text-warning">
              Activa estos 2 emails para reducir los no-shows
            </p>
            <p className="mt-0.5 text-xs text-warning">
              La confirmacion y el recordatorio de cita son los mas efectivos para que los pacientes lleguen.
            </p>
          </div>
        </div>
      )}

      <section className="rounded-[28px] border border-line bg-surface shadow-sm">
        {/* Header con contador */}
        <div className="flex items-center gap-3 border-b border-line px-6 py-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft">
            <Mail className="h-5 w-5 text-accent-strong" />
          </div>
          <div className="flex-1">
            <h3 className="text-base font-semibold text-ink">Emails automaticos</h3>
            <p className="text-xs text-ink-2">
              Activa o desactiva cada email. Personaliza el texto si lo necesitas.
            </p>
          </div>
          <div className="flex-shrink-0 rounded-xl bg-surface-2 px-3 py-1.5 text-xs font-medium text-ink-2">
            {totalEnabled} de {EMAIL_TEMPLATE_TYPES.length} activos
          </div>
        </div>

        {/* Grupos de templates */}
        {TEMPLATE_GROUPS.map((group, groupIdx) => (
          <div key={group.label}>
            {/* Separador de grupo */}
            <div
              className={`flex items-center gap-3 px-6 py-2.5 ${groupIdx === 0 ? "" : "border-t border-line"}`}
            >
              <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-3">
                {group.label}
              </span>
              <div className="flex-1 border-t border-line" />
            </div>

            {group.types.map((eventType) => {
              const meta = EMAIL_TEMPLATE_META[eventType];
              const existing = templates[eventType];
              const isEnabled = existing?.enabled ?? true;
              const isCustomized = !!existing;
              const isRecommended = RECOMMENDED.has(eventType);

              return (
                <div
                  key={eventType}
                  className={`flex items-center gap-4 px-6 py-3.5 transition-opacity ${isEnabled ? "opacity-100" : "opacity-40"}`}
                >
                  {/* Icono */}
                  <div
                    className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl ${TEMPLATE_COLORS[eventType]}`}
                  >
                    {TEMPLATE_ICONS[eventType]}
                  </div>

                  {/* Info */}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm font-medium text-ink">{meta.label}</p>
                      {isRecommended && (
                        <span className="flex items-center gap-0.5 rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-semibold text-warning ring-1 ring-amber-200">
                          <Sparkles className="h-2.5 w-2.5" />
                          Recomendado
                        </span>
                      )}
                      {isCustomized && isEnabled && (
                        <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-medium text-accent-strong">
                          Personalizado
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-ink-3">{meta.description}</p>
                    <button
                      type="button"
                      onClick={() => openEditor(eventType)}
                      className="mt-0.5 flex items-center gap-0.5 text-[11px] font-medium text-accent-strong hover:text-accent-strong"
                    >
                      Personalizar mensaje
                      <ChevronRight className="h-3 w-3" />
                    </button>
                  </div>

                  {/* Toggle */}
                  <button
                    type="button"
                    onClick={() => void handleToggleEnabled(eventType)}
                    className="flex-shrink-0 transition-transform active:scale-95"
                    title={isEnabled ? "Desactivar" : "Activar"}
                  >
                    {isEnabled ? (
                      <ToggleRight className="h-7 w-7 text-accent-strong" />
                    ) : (
                      <ToggleLeft className="h-7 w-7 text-ink-3" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </section>

      {success && (
        <div className="fixed bottom-6 right-6 z-50 rounded-2xl bg-success px-4 py-3 text-sm font-medium text-white shadow-lg shadow-emerald-500/30">
          {success}
        </div>
      )}
    </div>
  );
}
