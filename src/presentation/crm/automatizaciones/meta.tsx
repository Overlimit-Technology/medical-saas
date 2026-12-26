import { ArrowRightLeft, Bell, Clock, Columns3, FileText, Flag, GitBranch, GitMerge, Hourglass, ListTodo, LogOut, Mail, MailOpen, Megaphone, MessageCircle, Split, StickyNote, Tag, Tags, TimerReset, UserPlus, UserRound, Webhook, Zap, type LucideIcon } from "lucide-react";
import {
  CONDITION_LABEL,
  CONDITION_NEEDS_VALUE,
  PRIORITY_LABEL,
  TASK_TYPE_LABEL,
  type FlowStep,
  type FlowTrigger,
  type GraphNode,
  type StepType,
  type TriggerType,
} from "@/lib/crm/flows";

export type Option = { id: string; label: string };
export type Refs = { columns: Option[]; forms: Option[]; members: Option[]; flows: Option[]; campaigns: Option[]; designs: Option[]; metaForms?: Option[] };

export const STEP_ICON: Record<StepType, LucideIcon> = {
  wait: Clock,
  task: ListTodo,
  move: ArrowRightLeft,
  tag: Tag,
  untag: Tags,
  assign: UserRound,
  priority: Flag,
  note: StickyNote,
  notify: Bell,
  email: Mail,
  enroll_flow: GitMerge,
  exit_flow: LogOut,
  webhook: Webhook,
};
export const TRIGGER_ICON: Record<TriggerType, LucideIcon> = { lead_created: UserPlus, form_submitted: FileText, meta_lead: Megaphone, stage_changed: Columns3, lead_idle: Hourglass, tag_added: Tag, message_received: MessageCircle, email_engaged: MailOpen };
export const CONDITION_ICON = GitBranch;
export const SPLIT_ICON = Split;
export const TRIGGER_NODE_ICON = Zap;
export const WAIT_UNTIL_ICON = TimerReset;
export const STICKY_ICON = StickyNote;

export const CHANNELS: Option[] = [
  { id: "whatsapp", label: "WhatsApp" },
  { id: "instagram", label: "Instagram" },
  { id: "facebook", label: "Facebook" },
  { id: "tiktok", label: "TikTok" },
  { id: "email", label: "Correo" },
  { id: "website", label: "Sitio web y formularios" },
];

const name = (list: Option[], id: string | null | undefined) => list.find((o) => o.id === id)?.label;
const stageName = (refs: Refs, id: string) => (name(refs.columns, id) ?? "una etapa").split(" · ").pop();

/** «Cuando…» en una frase. */
export function triggerSentence(t: FlowTrigger | null, refs: Refs) {
  if (!t) return "Falta elegir cuándo empieza";
  switch (t.type) {
    case "lead_created":
      return t.channel ? `Llega un interesado nuevo por ${name(CHANNELS, t.channel) ?? t.channel}` : "Llega un interesado nuevo";
    case "form_submitted":
      return t.formId ? `Alguien envía «${name(refs.forms, t.formId) ?? "un formulario"}»` : "Alguien envía cualquier formulario";
    case "meta_lead":
      return t.formId ? `Alguien deja sus datos en el anuncio «${name(refs.metaForms ?? [], t.formId) ?? t.formId}»` : "Alguien deja sus datos en un anuncio de Facebook o Instagram";
    case "stage_changed":
      return t.columnId ? `Un interesado entra a «${stageName(refs, t.columnId)}»` : "Un interesado entra a una etapa (sin elegir)";
    case "lead_idle":
      return `Un interesado lleva ${t.days} ${t.days === 1 ? "día" : "días"} sin movimiento`;
    case "tag_added":
      return t.tag ? `Se agrega la etiqueta «${t.tag}»` : "Se agrega una etiqueta (sin elegir)";
    case "message_received":
      return t.channel ? `El interesado escribe por ${name(CHANNELS, t.channel) ?? t.channel}` : "El interesado escribe";
    case "email_engaged":
      return `${t.event === "clicked" ? "Hace clic en" : "Abre"} ${t.campaignId ? `«${name(refs.campaigns, t.campaignId) ?? "un correo"}»` : "un correo de campaña"}`;
  }
}

/** Resumen corto de un paso. */
export function stepSentence(s: FlowStep, refs: Refs) {
  switch (s.type) {
    case "wait":
      return `${s.amount} ${s.unit === "hours" ? (s.amount === 1 ? "hora" : "horas") : s.amount === 1 ? "día" : "días"}`;
    case "task":
      return `${TASK_TYPE_LABEL[s.taskType]}: ${s.title}`;
    case "move":
      return s.columnId ? `A «${stageName(refs, s.columnId)}»` : "Elige la etapa";
    case "tag":
    case "untag":
      return s.tag ? `«${s.tag}»` : "Escribe la etiqueta";
    case "assign":
      return name(refs.members, s.userId) ?? "Elige a quién";
    case "priority":
      return PRIORITY_LABEL[s.priority];
    case "note":
      return s.text || "Escribe la nota";
    case "notify":
      return s.message;
    case "email":
      return s.subject;
    case "enroll_flow":
      return name(refs.flows, s.flowId) ? `En «${name(refs.flows, s.flowId)}»` : "Elige la automatización";
    case "exit_flow":
      return s.flowId ? `De «${name(refs.flows, s.flowId) ?? "una automatización"}»` : "De todas las demás";
    case "webhook":
      return s.url.replace(/^https:\/\//, "") || "Escribe la dirección";
  }
}

/** Subtítulo de un nodo del lienzo. */
export function nodeSentence(n: GraphNode, trigger: FlowTrigger | null, refs: Refs) {
  if (n.kind === "trigger") return triggerSentence(trigger, refs);
  if (n.kind === "split") return `${n.percentA}% por un lado y ${100 - n.percentA}% por el otro`;
  if (n.kind === "sticky") return n.text;
  if (n.kind === "condition" || n.kind === "wait_until") {
    const c = n.cond;
    const v = !CONDITION_NEEDS_VALUE[c.field]
      ? ""
      : c.field === "stage"
        ? ` «${stageName(refs, c.value)}»`
        : c.field === "channel"
          ? ` ${name(CHANNELS, c.value) ?? "…"}`
          : c.field === "priority"
            ? ` ${PRIORITY_LABEL[c.value as keyof typeof PRIORITY_LABEL] ?? "…"}`
            : ` «${c.value || "…"}»`;
    const sentence = `${c.op === "is_not" ? "No: " : ""}${CONDITION_LABEL[c.field].toLowerCase()}${v}`;
    return n.kind === "wait_until" ? `${sentence} · hasta ${n.days} ${n.days === 1 ? "día" : "días"}` : sentence;
  }
  return stepSentence(n.step as FlowStep, refs);
}
