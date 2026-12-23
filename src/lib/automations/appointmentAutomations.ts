import { z } from "zod";

/**
 * OP01 · Definiciones compartidas (servidor y pantalla) de las automatizaciones de citas:
 * cuándo se activan, qué hacen, validación y la frase «cuando pasa esto, hacer esto».
 */

export type AutomationTrigger = "created" | "before_start" | "unconfirmed_before" | "cancelled" | "no_show" | "completed" | "payment_pending" | "consent_unsigned" | "consent_link_pending";
export type AutomationAction = "task" | "message" | "alert" | "consent";

/** offset: "before" = X horas antes de la cita; "after" = X horas después; null = al instante. */
export const TRIGGERS: Record<AutomationTrigger, { label: string; offset: "before" | "after" | null; offsetLabel?: string; hint: string }> = {
  created: { label: "Se agenda una cita", offset: null, hint: "Al agendar desde la agenda, la reserva online o un plan." },
  before_start: { label: "Faltan unas horas para la cita", offset: "before", offsetLabel: "horas antes de la cita", hint: "Esté o no confirmada. Sirve, por ejemplo, para enviar el consentimiento con tiempo." },
  unconfirmed_before: { label: "La cita sigue sin confirmar", offset: "before", offsetLabel: "horas antes de la cita", hint: "Cuando faltan esas horas y el paciente no ha confirmado." },
  cancelled: { label: "Se cancela una cita", offset: null, hint: "La cancele el paciente o el equipo." },
  no_show: { label: "El paciente no vino", offset: null, hint: "Al marcar la inasistencia." },
  completed: { label: "La cita se atendió", offset: "after", offsetLabel: "horas después de la cita (0 = al instante)", hint: "Útil para un llamado de seguimiento." },
  payment_pending: { label: "Quedó sin cobrar", offset: "after", offsetLabel: "horas después de la cita", hint: "Atendida y con el pago pendiente." },
  consent_unsigned: { label: "Consentimiento sin firmar", offset: "after", offsetLabel: "horas después de crearlo", hint: "Ficha de consentimiento de la cita sin la firma." },
  consent_link_pending: { label: "Consentimiento enviado y sin firmar", offset: "after", offsetLabel: "horas después de enviarlo", hint: "El paciente recibió el enlace para firmar desde su casa y todavía no lo firma." },
};

export const ACTION_LABEL: Record<AutomationAction, string> = { task: "Crear una tarea", message: "Enviar un mensaje al paciente", alert: "Avisar al equipo", consent: "Enviar el consentimiento para firmar" };

/**
 * F-004 · Enviar el consentimiento solo tiene sentido antes de la cita: al agendarla o unas horas antes. Se envían los
 * que pide la cita (tratamientos del plan y tipo de atención) y que el paciente todavía no firma ni tiene pendientes.
 */
export const CONSENT_TRIGGERS: AutomationTrigger[] = ["created", "before_start", "unconfirmed_before"];

export const MESSAGE_TEMPLATES = {
  recordatorio_cita: "Recordatorio de cita (con enlace para confirmar, cancelar o cambiar)",
  cita_cancelada: "Cita cancelada por la clínica",
} as const;
export type AutomationTemplate = keyof typeof MESSAGE_TEMPLATES;

/** Qué mensaje tiene sentido para cada disparador (no se manda un recordatorio de una cita cancelada). */
export const TEMPLATES_FOR: Partial<Record<AutomationTrigger, AutomationTemplate[]>> = {
  created: ["recordatorio_cita"],
  unconfirmed_before: ["recordatorio_cita"],
  cancelled: ["cita_cancelada"],
};

export const ASSIGN_LABEL = { SECRETARY: "Recepción", ADMIN: "Administración", doctor: "El profesional de la cita" } as const;
export type AutomationAssign = keyof typeof ASSIGN_LABEL;
export const TASK_TYPES = ["CALL", "CONFIRM", "CHARGE", "SIGNATURE", "FOLLOW_UP", "MESSAGE", "OTHER"] as const;

export type AutomationConfig = {
  title?: string;
  assign?: AutomationAssign;
  dueHours?: number;
  taskType?: (typeof TASK_TYPES)[number];
  template?: AutomationTemplate;
  roles?: Array<"ADMIN" | "SECRETARY" | "DOCTOR">;
};

const configSchema = z.object({
  title: z.string().trim().max(160).optional(),
  assign: z.enum(["SECRETARY", "ADMIN", "doctor"]).optional(),
  dueHours: z.number().int().min(0).max(720).optional(),
  taskType: z.enum(TASK_TYPES).optional(),
  template: z.enum(["recordatorio_cita", "cita_cancelada"]).optional(),
  roles: z.array(z.enum(["ADMIN", "SECRETARY", "DOCTOR"])).max(3).optional(),
});

export const automationInputSchema = z
  .object({
    name: z.string().trim().min(1, "Ponle un nombre.").max(120),
    trigger: z.enum(["created", "before_start", "unconfirmed_before", "cancelled", "no_show", "completed", "payment_pending", "consent_unsigned", "consent_link_pending"]),
    offsetHours: z.number().int().min(0).max(720).default(0),
    action: z.enum(["task", "message", "alert", "consent"]),
    config: configSchema.default({}),
  })
  .superRefine((v, ctx) => {
    const t = TRIGGERS[v.trigger];
    if (t.offset === null && v.offsetHours !== 0) ctx.addIssue({ code: "custom", path: ["offsetHours"], message: "Eso pasa al instante: no lleva horas." });
    if (v.action === "consent" && !CONSENT_TRIGGERS.includes(v.trigger))
      ctx.addIssue({ code: "custom", path: ["action"], message: "El consentimiento se envía antes de la cita: elige «Se agenda una cita» o «Faltan unas horas para la cita»." });
    if ((v.trigger === "unconfirmed_before" || v.trigger === "before_start") && v.offsetHours < 1) ctx.addIssue({ code: "custom", path: ["offsetHours"], message: "Indica cuántas horas antes de la cita." });
    if (v.action === "message") {
      const allowed = TEMPLATES_FOR[v.trigger] ?? [];
      if (!allowed.length) ctx.addIssue({ code: "custom", path: ["action"], message: "Para ese caso no hay un mensaje al paciente: usa una tarea o un aviso." });
      else if (!v.config.template || !allowed.includes(v.config.template)) ctx.addIssue({ code: "custom", path: ["config", "template"], message: "Elige un mensaje que sirva para ese caso." });
    }
    if (v.action === "alert" && !(v.config.roles ?? []).length) ctx.addIssue({ code: "custom", path: ["config", "roles"], message: "Elige a quién avisar." });
  });

export type AutomationInput = z.input<typeof automationInputSchema>;

const DEFAULT_TITLES: Record<AutomationTrigger, string> = {
  created: "Revisar cita nueva · {paciente} ({fecha} {hora})",
  unconfirmed_before: "Llamar para confirmar · {paciente} ({fecha} {hora})",
  cancelled: "Ofrecer otra hora · {paciente} canceló ({fecha} {hora})",
  before_start: "Preparar la cita · {paciente} ({fecha} {hora})",
  no_show: "Llamar: no vino · {paciente} ({fecha} {hora})",
  completed: "Seguimiento · {paciente} (atendido el {fecha})",
  payment_pending: "Cobrar · {paciente} ({fecha} {hora})",
  consent_unsigned: "Falta la firma del consentimiento · {paciente} ({fecha})",
  consent_link_pending: "Recordar la firma del consentimiento · {paciente} ({fecha})",
};
export const defaultTaskTitle = (t: AutomationTrigger) => DEFAULT_TITLES[t];

/** Tipo de tarea por defecto según el disparador (la tarea de firma se ve como «Firma» en Tareas). */
export function defaultTaskType(t: AutomationTrigger): (typeof TASK_TYPES)[number] {
  if (t === "consent_unsigned" || t === "consent_link_pending") return "SIGNATURE";
  if (t === "unconfirmed_before") return "CONFIRM";
  if (t === "payment_pending") return "CHARGE";
  if (t === "no_show" || t === "cancelled") return "CALL";
  return "FOLLOW_UP";
}

/** Reemplaza {paciente}, {fecha}, {hora} y {profesional}. */
export const fillTitle = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{(paciente|fecha|hora|profesional)\}/g, (_m, k: string) => vars[k] ?? "");

const span = (h: number) => (h >= 48 && h % 24 === 0 ? `${h / 24} días` : `${h} ${h === 1 ? "hora" : "horas"}`);

/** El «cuando» de la frase, según cuántas horas. */
const WHEN: Record<AutomationTrigger, (h: number) => string> = {
  created: () => "Cuando se agenda una cita",
  before_start: (h) => `Cuando faltan ${span(h)} para la cita`,
  unconfirmed_before: (h) => `Cuando faltan ${span(h)} y la cita sigue sin confirmar`,
  cancelled: () => "Cuando se cancela una cita",
  no_show: () => "Cuando un paciente no llega a su cita",
  completed: (h) => (h ? `${span(h)} después de atender a un paciente` : "Cuando se atiende a un paciente"),
  payment_pending: (h) => (h ? `Cuando una cita lleva ${span(h)} sin cobrar` : "Cuando una cita queda sin cobrar"),
  consent_unsigned: (h) => (h ? `Cuando un consentimiento lleva ${span(h)} sin firmar` : "Cuando un consentimiento queda sin firmar"),
  consent_link_pending: (h) => (h ? `Cuando un consentimiento se envió hace ${span(h)} y sigue sin firmar` : "Cuando se envía un consentimiento y falta la firma"),
};

/** «Cuando faltan 24 horas y la cita sigue sin confirmar, crear una tarea para recepción.» */
export function describeAutomation(r: { trigger: AutomationTrigger; offsetHours: number; action: AutomationAction; config: AutomationConfig }) {
  const when = WHEN[r.trigger]?.(r.offsetHours) ?? r.trigger;
  let what = "";
  if (r.action === "task") {
    const who = r.config.assign ?? "SECRETARY";
    what = `crear una tarea para ${who === "doctor" ? "el profesional de la cita" : ASSIGN_LABEL[who].toLowerCase()}`;
  }
  if (r.action === "message") what = r.config.template === "cita_cancelada" ? "avisar al paciente que se canceló" : "enviar un recordatorio al paciente";
  if (r.action === "consent") what = "enviar al paciente el enlace para firmar sus consentimientos";
  if (r.action === "alert") {
    const who = (r.config.roles ?? []).map((x) => (x === "ADMIN" ? "administración" : x === "SECRETARY" ? "recepción" : "el profesional"));
    what = `avisar a ${who.join(" y ") || "recepción"}`;
  }
  return `${when}, ${what}.`;
}
