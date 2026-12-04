import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { addDaysToDateString, chileDateString, chileLocalToDate } from "@/lib/chileTime";
import {
  fillName,
  graphFromSteps,
  graphSchema,
  nodeTitle,
  PRIORITY_LABEL,
  stepSchema,
  triggerSchema,
  type FlowCondition,
  type FlowGraph,
  type FlowRunLogEntry,
  type FlowStep,
  type FlowTrigger,
  type GraphNode,
  type Port,
} from "@/lib/crm/flows";
import { TareasService } from "@/server/tareas/TareasService";
import { InternalAlertsService } from "@/server/internal-alerts/InternalAlertsService";
import { bulkProvider, sendBulkEmail } from "@/server/mass/bulkMailer";
import { unsubscribeToken } from "@/server/mass/unsubscribe";
import { designSchema, fillVars, renderEmail, renderText, type EmailDesign } from "@/lib/crm/emailDesign";
import { clinicVars, designKeys, personVars } from "@/server/crm/emailVars";
import { libraryItem } from "@/lib/crm/emailLibrary";

/**
 * Motor de flujos del CRM (fase 3, D-172; lienzo con ramas, D-177).
 *
 * - `emit` inscribe al interesado en los flujos activos cuyo disparador coincide y avanza enseguida
 *   hasta la primera espera. Lo llaman la creación de interesados, el cambio de etapa y los formularios.
 * - `runDue` (cron cada pocos minutos) retoma las esperas vencidas e inscribe a los detenidos (lead_idle).
 *
 * La inscripción guarda el nodo donde va (`nodeId`). Una «Condición» elige la salida Sí o No según los
 * datos del interesado; una «División A/B» elige al azar según el porcentaje. Si una salida no está
 * conectada, el flujo termina ahí. El lienzo no admite ciclos (lo valida graphSchema).
 *
 * Cada flujo actúa en nombre de quien lo activó: si esa persona ya no es administradora con permiso de
 * Interesados, el paso falla y no se hace nada. Una inscripción se cancela si el interesado se archiva o
 * se convierte en paciente. Los movimientos que hace un flujo no disparan otros flujos (evita ciclos).
 */

export type FlowEvent =
  | { type: "lead_created"; channel: string }
  | { type: "form_submitted"; formId: string }
  | { type: "stage_changed"; columnId: string }
  | { type: "tag_added"; tag: string }
  | { type: "message_received"; channel: string }
  | { type: "email_engaged"; event: "opened" | "clicked"; campaignId: string };

const MAX_NODES_PER_PASS = 40;

function matches(trigger: FlowTrigger, event: FlowEvent) {
  if (trigger.type !== event.type) return false;
  if (trigger.type === "lead_created" && event.type === "lead_created") return !trigger.channel || trigger.channel === event.channel;
  if (trigger.type === "form_submitted" && event.type === "form_submitted") return !trigger.formId || trigger.formId === event.formId;
  if (trigger.type === "stage_changed" && event.type === "stage_changed") return trigger.columnId === event.columnId;
  if (trigger.type === "tag_added" && event.type === "tag_added") return trigger.tag.trim().toLowerCase() === event.tag.trim().toLowerCase();
  if (trigger.type === "message_received" && event.type === "message_received") return !trigger.channel || trigger.channel === event.channel;
  if (trigger.type === "email_engaged" && event.type === "email_engaged") return trigger.event === event.event && (!trigger.campaignId || trigger.campaignId === event.campaignId);
  return false;
}

/** El lienzo del flujo; los flujos antiguos (solo `steps`) se arman en línea. */
export function graphOf(flow: { graph: Prisma.JsonValue | null; steps: Prisma.JsonValue }): FlowGraph {
  if (flow.graph) {
    const g = graphSchema.safeParse(flow.graph);
    if (g.success) return g.data as FlowGraph;
  }
  const steps = stepSchema.array().safeParse(flow.steps);
  return graphFromSteps(steps.success ? steps.data : []);
}

const nextOf = (g: FlowGraph, from: string, port: Port) => g.edges.find((e) => e.source === from && e.port === port)?.target ?? null;

const appOrigin = () => {
  const url = process.env.APP_PUBLIC_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim();
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

class StepError extends Error {}
/** El paso no se hace ahora: se reintenta en `until` (horas de silencio, D-185). */
class DeferError extends Error {
  constructor(public until: Date) {
    super("deferred");
  }
}

/** Si ahora es hora de silencio de la sede, cuándo termina (si no, null). */
export function quietUntil(start: string | null | undefined, end: string | null | undefined, now = new Date()): Date | null {
  if (!start || !end || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end) || start === end) return null;
  const hhmm = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" }).format(now);
  const today = chileDateString(now);
  const overnight = start > end;
  const quiet = overnight ? hhmm >= start || hhmm < end : hhmm >= start && hhmm < end;
  if (!quiet) return null;
  const endDay = overnight && hhmm >= start ? addDaysToDateString(today, 1) : today;
  return chileLocalToDate(endDay, end);
}

async function actorFor(clinicId: string, userId: string | null) {
  if (!userId) throw new StepError("El flujo no tiene a nadie a cargo. Actívalo otra vez.");
  const member = await prisma.clinicMembership.findFirst({
    where: { userId, clinicId, status: "ACTIVE", clinic: { isActive: true }, user: { status: "ACTIVE" } },
    select: { user: { select: { id: true, role: true, permissions: true, isSuperAdmin: true } } },
  });
  const u = member?.user;
  if (!u || !(u.role === "ADMIN" || u.isSuperAdmin) || !hasPermission(u.role, u.permissions, "LEADS", u.isSuperAdmin)) {
    throw new StepError("Quien activó el flujo ya no tiene permiso. Actívalo otra vez desde Automatizaciones.");
  }
  return { userId: u.id, clinicId, role: u.role, permissions: u.permissions, isSuperAdmin: u.isSuperAdmin };
}

const LEAD_SELECT = {
  id: true, name: true, email: true, tags: true, channel: true, columnId: true, priority: true,
  assignedDoctorId: true, communicationsConsent: true, archived: true, converted: true,
} as const;
type Lead = Prisma.CrmLeadGetPayload<{ select: typeof LEAD_SELECT }>;

const tagsOf = (lead: Lead) => (Array.isArray(lead.tags) ? lead.tags.filter((t): t is string => typeof t === "string") : []);

/** ¿Se cumple la condición? (para la salida Sí). */
export function evaluate(cond: FlowCondition, lead: Pick<Lead, "tags" | "channel" | "columnId" | "email" | "communicationsConsent" | "priority" | "assignedDoctorId">, extra: { replied?: boolean } = {}) {
  const v = cond.value.trim().toLowerCase();
  let yes: boolean;
  switch (cond.field) {
    case "tag":
      yes = tagsOf(lead as Lead).some((t) => t.toLowerCase() === v);
      break;
    case "channel":
      yes = lead.channel.toLowerCase() === v;
      break;
    case "stage":
      yes = lead.columnId === cond.value;
      break;
    case "email":
      yes = Boolean(lead.email.trim());
      break;
    case "consent":
      yes = lead.communicationsConsent === true;
      break;
    case "priority":
      yes = lead.priority === cond.value;
      break;
    case "assigned":
      yes = Boolean(lead.assignedDoctorId);
      break;
    case "replied":
      yes = extra.replied === true;
      break;
  }
  return cond.op === "is" ? yes : !yes;
}

/** Webhook: solo https y a direcciones públicas (no a la red interna del servidor). */
function publicHttps(raw: string) {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const h = u.hostname.toLowerCase();
  const privateHost =
    h === "localhost" || h.endsWith(".localhost") || h.endsWith(".internal") || h.endsWith(".local") ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h.includes(":") || /^\[/.test(h);
  return u.protocol === "https:" && !u.username && !u.password && !privateHost ? u.href : null;
}

/** ¿El interesado escribió desde que entró al flujo? */
async function repliedSince(leadId: string, since: Date) {
  const n = await prisma.crmLeadMessage.count({ where: { leadId, direction: "inbound", createdAt: { gte: since } } });
  return n > 0;
}

/** Ejecuta un paso de acción (no «Esperar»). Devuelve la nota para el historial. */
async function execute(step: FlowStep, flow: { id: string; clinicId: string; updatedBy: string | null }, lead: Lead): Promise<string> {
  const actor = await actorFor(flow.clinicId, flow.updatedBy);
  switch (step.type) {
    case "task": {
      const due = addDaysToDateString(chileDateString(new Date()), step.dueInDays);
      await TareasService.create(actor, {
        title: fillName(step.title, lead.name, true).slice(0, 160),
        type: step.taskType,
        dueDate: due,
        leadId: lead.id,
        assignedToUserId: step.assignTo || null,
        tags: ["Automatización"],
      });
      return "Tarea creada.";
    }
    case "move": {
      const col = await prisma.leadColumn.findFirst({ where: { id: step.columnId, clinicId: flow.clinicId }, select: { id: true, name: true } });
      if (!col) throw new StepError("La etapa ya no existe.");
      const current = await prisma.crmLead.findUnique({ where: { id: lead.id }, select: { columnId: true, column: { select: { name: true } } } });
      if (current?.columnId === col.id) return `Ya estaba en «${col.name}».`;
      await prisma.$transaction([
        prisma.crmLead.update({ where: { id: lead.id }, data: { columnId: col.id } }),
        prisma.crmLeadActivity.create({ data: { leadId: lead.id, type: "moved", fromValue: current?.column.name ?? null, toValue: col.name, userName: "Automatización" } }),
      ]);
      lead.columnId = col.id;
      return `Movido a «${col.name}».`;
    }
    case "tag": {
      const tags = tagsOf(lead);
      if (tags.includes(step.tag)) return `Ya tenía la etiqueta «${step.tag}».`;
      lead.tags = [...tags, step.tag];
      await prisma.crmLead.update({ where: { id: lead.id }, data: { tags: lead.tags } });
      return `Etiqueta «${step.tag}» agregada.`;
    }
    case "untag": {
      const tags = tagsOf(lead);
      const rest = tags.filter((t) => t.toLowerCase() !== step.tag.toLowerCase());
      if (rest.length === tags.length) return `No tenía la etiqueta «${step.tag}».`;
      lead.tags = rest;
      await prisma.crmLead.update({ where: { id: lead.id }, data: { tags: rest } });
      return `Etiqueta «${step.tag}» quitada.`;
    }
    case "assign": {
      const member = await prisma.clinicMembership.findFirst({ where: { userId: step.userId, clinicId: flow.clinicId, status: "ACTIVE" }, select: { userId: true } });
      if (!member) throw new StepError("La persona elegida ya no está en la sede.");
      await prisma.crmLead.update({ where: { id: lead.id }, data: { assignedDoctorId: member.userId } });
      lead.assignedDoctorId = member.userId;
      return "Responsable asignado.";
    }
    case "priority": {
      await prisma.crmLead.update({ where: { id: lead.id }, data: { priority: step.priority } });
      lead.priority = step.priority;
      return `Prioridad: ${PRIORITY_LABEL[step.priority]}.`;
    }
    case "note": {
      await prisma.crmLeadNote.create({ data: { leadId: lead.id, text: fillName(step.text, lead.name, true).slice(0, 1000) } });
      return "Nota agregada.";
    }
    case "notify": {
      await InternalAlertsService.createAndDispatch({
        origin: appOrigin() ?? "",
        clinicId: flow.clinicId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        title: "Automatización del CRM",
        message: fillName(step.message, lead.name, true).slice(0, 300),
        referenceType: "LEAD",
        referenceId: lead.id,
        targetRoles: ["ADMIN", "SECRETARY"],
        includeActor: true,
        dispatchEmail: false,
      });
      return "Aviso enviado al equipo.";
    }
    case "email": {
      // Solo con correo y consentimiento vigente, y si la sede tiene los envíos habilitados.
      if (!lead.email) return "Omitido: el interesado no tiene correo.";
      if (lead.communicationsConsent !== true) return "Omitido: no aceptó recibir comunicaciones.";
      const blocked = await prisma.crmEmailSuppression.findUnique({ where: { clinicId_email: { clinicId: flow.clinicId, email: lead.email.trim().toLowerCase() } }, select: { reason: true } });
      if (blocked) return `Omitido: el correo tuvo ${blocked.reason === "bounce" ? "un rebote" : "un reclamo de spam"}.`;
      if (!step.design && !step.body.trim()) throw new StepError("El correo no tiene mensaje ni diseño.");
      const clinic = await prisma.clinic.findUnique({ where: { id: flow.clinicId }, select: { name: true, settings: { select: { massMessagingEnabled: true } } } });
      if (!clinic?.settings?.massMessagingEnabled) return "Omitido: los envíos de correo están desactivados en la sede.";
      const quiet = await prisma.clinicSettings.findUnique({ where: { clinicId: flow.clinicId }, select: { crmQuietStart: true, crmQuietEnd: true } });
      const until = quietUntil(quiet?.crmQuietStart, quiet?.crmQuietEnd);
      if (until) throw new DeferError(until);
      const origin = appOrigin();
      if (!origin) throw new StepError("Falta la dirección pública de la app (APP_PUBLIC_URL) para el enlace de baja.");
      const unsubscribeUrl = `${origin}/baja/${unsubscribeToken(`lead${lead.id}`)}`;
      // Correo diseñado (plantilla o biblioteca), si el paso lo pide.
      let designed: EmailDesign | null = null;
      if (step.design?.startsWith("lib:")) designed = libraryItem(step.design.slice(4))?.design() ?? null;
      if (step.design?.startsWith("tpl:")) {
        const t = await prisma.crmEmailTemplate.findFirst({ where: { id: step.design.slice(4), clinicId: flow.clinicId }, select: { design: true } });
        const d = designSchema.safeParse(t?.design);
        designed = d.success ? d.data : null;
      }
      if (step.design && !designed) throw new StepError("El diseño elegido ya no existe.");
      // Variables del correo: datos de la sede, de la persona y su próxima cita si ya es paciente.
      const keys = designKeys(designed, step.subject, step.body);
      const vars = { ...(await clinicVars(flow.clinicId, keys)), ...(await personVars(flow.clinicId, { kind: "lead", refId: lead.id, email: lead.email }, keys)) };
      const vctx = { name: lead.name, clinicName: clinic.name, vars };
      if (designed) {
        const full = await prisma.clinic.findUnique({ where: { id: flow.clinicId }, select: { logo: true, settings: { select: { googleReviewUrl: true } } } });
        const ctx = { clinicName: clinic.name, logoUrl: full?.logo ?? null, reviewUrl: full?.settings?.googleReviewUrl ?? null, name: lead.name, vars, unsubscribeUrl };
        await sendBulkEmail({ provider: bulkProvider(), to: lead.email, subject: fillVars(step.subject, vctx), html: renderEmail(designed, ctx), text: renderText(designed, ctx), fromName: clinic.name, unsubscribeUrl });
        return "Correo diseñado enviado.";
      }
      const body = fillVars(step.body, vctx);
      const footer = `Recibes este correo porque aceptaste recibir novedades de ${clinic.name}.`;
      await sendBulkEmail({
        provider: bulkProvider(),
        to: lead.email,
        subject: fillVars(step.subject, vctx),
        html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#0d1b2a;max-width:560px;margin:0 auto">${esc(body).replace(/\n/g, "<br/>")}</div>
<p style="max-width:560px;margin:20px auto 0;font-size:12px;color:#6b7a89">${esc(footer)}<br/><a href="${esc(unsubscribeUrl)}" style="color:#6b7a89">Dejar de recibir estos correos</a></p>`,
        text: `${body}\n\n—\n${footer}\nDejar de recibir estos correos: ${unsubscribeUrl}`,
        fromName: clinic.name,
        unsubscribeUrl,
      });
      return "Correo enviado.";
    }
    case "enroll_flow": {
      if (step.flowId === flow.id) throw new StepError("Un flujo no puede inscribir en sí mismo.");
      const other = await prisma.crmFlow.findFirst({ where: { id: step.flowId, clinicId: flow.clinicId }, select: { id: true, name: true, status: true, allowReentry: true } });
      if (!other) throw new StepError("El flujo elegido ya no existe.");
      if (other.status !== "active") return `«${other.name}» no está activo: no se inscribió.`;
      const runId = await FlowEngine.enroll(other, flow.clinicId, lead.id);
      if (!runId) return `Ya estaba en «${other.name}».`;
      void FlowEngine.advance(runId);
      return `Inscrito en «${other.name}».`;
    }
    case "exit_flow": {
      const r = await prisma.crmFlowRun.updateMany({
        where: { leadId: lead.id, status: { in: ["waiting", "running"] }, flowId: step.flowId ? step.flowId : { not: flow.id } },
        data: { status: "cancelled", nextAt: null },
      });
      return r.count ? `Salió de ${r.count} ${r.count === 1 ? "flujo" : "flujos"}.` : "No estaba en otros flujos.";
    }
    case "webhook": {
      const url = publicHttps(step.url);
      if (!url) throw new StepError("El webhook debe ser una dirección https pública.");
      // Solo datos de contacto del interesado: nunca datos clínicos.
      const body = { event: "zensya.crm.flow", flow: { id: flow.id }, lead: { id: lead.id, name: lead.name, email: lead.email, channel: lead.channel, tags: tagsOf(lead) }, at: new Date().toISOString() };
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": "Zensya-CRM" }, body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(6000) }).catch(() => null);
      if (!res) throw new StepError("El webhook no respondió.");
      if (!res.ok) throw new StepError(`El webhook respondió ${res.status}.`);
      return `Webhook enviado (${res.status}).`;
    }
    case "wait":
      return "";
  }
}

export const FlowEngine = {
  /** Inscribe al interesado en los flujos activos que coinciden con el evento. No lanza errores. */
  async emit(clinicId: string, event: FlowEvent, leadId: string) {
    try {
      // Algo cambió en el interesado: las inscripciones en «Esperar hasta» revisan su condición ya.
      const waiting = await prisma.crmFlowRun.findMany({ where: { leadId, clinicId, status: "waiting", waitUntil: { not: null } }, select: { id: true } });
      if (waiting.length) {
        await prisma.crmFlowRun.updateMany({ where: { id: { in: waiting.map((w) => w.id) } }, data: { nextAt: new Date() } });
        for (const w of waiting) await this.advance(w.id);
      }
      const flows = await prisma.crmFlow.findMany({ where: { clinicId, status: "active" }, select: { id: true, trigger: true, allowReentry: true } });
      for (const flow of flows) {
        const trigger = triggerSchema.safeParse(flow.trigger);
        if (!trigger.success || !matches(trigger.data, event)) continue;
        const runId = await this.enroll(flow, clinicId, leadId);
        if (runId) await this.advance(runId);
      }
    } catch (error) {
      console.error("[flows] no se pudo procesar el evento", event.type, error);
    }
  },

  async enroll(flow: { id: string; allowReentry: boolean }, clinicId: string, leadId: string, notBefore?: Date) {
    const previous = await prisma.crmFlowRun.findFirst({
      where: { flowId: flow.id, leadId, ...(flow.allowReentry ? { OR: [{ status: { in: ["waiting", "running"] } }, ...(notBefore ? [{ createdAt: { gte: notBefore } }] : [])] } : {}) },
      select: { id: true },
    });
    if (previous) return null;
    const [run] = await prisma.$transaction([
      prisma.crmFlowRun.create({ data: { flowId: flow.id, clinicId, leadId, status: "waiting", nextAt: new Date(), nodeId: "trigger" }, select: { id: true } }),
      prisma.crmFlow.update({ where: { id: flow.id }, data: { enrolled: { increment: 1 } }, select: { id: true } }),
    ]);
    return run.id;
  },

  /** Avanza una inscripción desde su nodo hasta la próxima espera o el final. */
  async advance(runId: string) {
    const now = new Date();
    const claim = await prisma.crmFlowRun.updateMany({ where: { id: runId, status: "waiting", nextAt: { lte: now } }, data: { status: "running" } });
    if (!claim.count) return;
    const run = await prisma.crmFlowRun.findUnique({
      where: { id: runId },
      select: {
        id: true, step: true, nodeId: true, log: true, waitUntil: true, createdAt: true,
        flow: { select: { id: true, clinicId: true, status: true, graph: true, steps: true, updatedBy: true } },
        lead: { select: LEAD_SELECT },
      },
    });
    if (!run) return;
    const log = (Array.isArray(run.log) ? run.log : []) as FlowRunLogEntry[];
    const g = graphOf(run.flow);
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    // Inscripciones anteriores al lienzo: `step` era el índice del próximo paso (nodo n{step+1}).
    let current: string | null = run.nodeId ?? (run.step === 0 ? "trigger" : `n${run.step + 1}`);
    let count = run.step;
    const push = (node: GraphNode | undefined, ok: boolean, note: string) => log.push({ at: new Date().toISOString(), step: count, node: node?.id, ok, note });
    let waitUntil: Date | null = run.waitUntil;
    const finish = async (status: "done" | "failed" | "cancelled" | "waiting", nextAt: Date | null = null) => {
      await prisma.crmFlowRun.update({ where: { id: run.id }, data: { status, step: count, nodeId: current, waitUntil, log: log.slice(-60) as unknown as Prisma.InputJsonValue, nextAt } });
      if (status === "done") await prisma.crmFlow.update({ where: { id: run.flow.id }, data: { completed: { increment: 1 } } });
      if (status === "failed") await prisma.crmFlow.update({ where: { id: run.flow.id }, data: { failed: { increment: 1 } } });
    };

    if (run.flow.status !== "active") {
      // En pausa: se retoma cuando vuelva a activarse.
      await prisma.crmFlowRun.update({ where: { id: run.id }, data: { status: "waiting", nextAt: new Date(now.getTime() + 60 * 60_000) } });
      return;
    }
    if (run.lead.archived || run.lead.converted) {
      push(byId.get(current ?? ""), true, run.lead.converted ? "Se volvió paciente: el flujo terminó." : "Interesado archivado: el flujo terminó.");
      return finish("cancelled");
    }

    for (let i = 0; i < MAX_NODES_PER_PASS && current; i += 1) {
      const node = byId.get(current);
      if (!node) {
        // El nodo se borró del lienzo mientras la inscripción esperaba.
        push(undefined, false, "El paso donde iba ya no existe en el flujo.");
        current = null;
        return finish("failed");
      }
      if (node.kind === "trigger") {
        current = nextOf(g, node.id, "next");
        continue;
      }
      if (node.kind === "sticky") {
        current = null;
        continue;
      }
      if (node.kind === "wait_until") {
        const now2 = new Date();
        if (!waitUntil) waitUntil = new Date(now2.getTime() + node.days * 86_400_000);
        const replied = node.cond.field === "replied" ? await repliedSince(run.lead.id, run.createdAt) : false;
        const yes = evaluate(node.cond, run.lead, { replied });
        if (!yes && now2 < waitUntil) {
          // Sigue esperando: se revisa cada hora (y antes, si cambia algo del interesado).
          return finish("waiting", new Date(Math.min(waitUntil.getTime(), now2.getTime() + 60 * 60_000)));
        }
        push(node, true, yes ? `${nodeTitle(node)}: se cumplió.` : `${nodeTitle(node)}: pasó el plazo.`);
        waitUntil = null;
        current = nextOf(g, node.id, yes ? "yes" : "no");
        count += 1;
        continue;
      }
      if (node.kind === "condition") {
        const replied = node.cond.field === "replied" ? await repliedSince(run.lead.id, run.createdAt) : false;
        const yes = evaluate(node.cond, run.lead, { replied });
        push(node, true, `${nodeTitle(node)}: ${yes ? "sí" : "no"}.`);
        current = nextOf(g, node.id, yes ? "yes" : "no");
        count += 1;
        continue;
      }
      if (node.kind === "split") {
        const a = Math.random() * 100 < node.percentA;
        push(node, true, `División: rama ${a ? "A" : "B"}.`);
        current = nextOf(g, node.id, a ? "a" : "b");
        count += 1;
        continue;
      }
      const parsed = stepSchema.safeParse(node.step);
      if (!parsed.success) {
        push(node, false, `${nodeTitle(node)}: el paso está incompleto.`);
        return finish("failed");
      }
      const step = parsed.data;
      if (step.type === "wait") {
        const ms = step.amount * (step.unit === "hours" ? 3_600_000 : 86_400_000);
        push(node, true, `Esperando ${step.amount} ${step.unit === "hours" ? (step.amount === 1 ? "hora" : "horas") : step.amount === 1 ? "día" : "días"}.`);
        current = nextOf(g, node.id, "next");
        count += 1;
        if (!current) return finish("done");
        return finish("waiting", new Date(Date.now() + ms));
      }
      try {
        const note = await execute(step, run.flow, run.lead);
        push(node, true, note);
        current = nextOf(g, node.id, "next");
        count += 1;
      } catch (error) {
        if (error instanceof DeferError) {
          // Horas de silencio: el mismo paso se hace al terminar.
          push(node, true, `En horas de silencio: se enviará a las ${error.until.toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", timeZone: "America/Santiago" })}.`);
          return finish("waiting", error.until);
        }
        const note = error instanceof StepError ? error.message : "No se pudo completar el paso.";
        if (!(error instanceof StepError)) console.error("[flows] paso fallido", run.flow.id, node.id, error);
        push(node, false, note);
        return finish("failed");
      }
    }
    return current ? finish("waiting", new Date()) : finish("done");
  },

  /** Cron: inscribe a los detenidos y retoma las esperas vencidas. */
  async runDue(limit = 50) {
    const now = new Date();
    let enrolled = 0;
    const idleFlows = await prisma.crmFlow.findMany({ where: { status: "active" }, select: { id: true, clinicId: true, trigger: true, allowReentry: true } });
    for (const flow of idleFlows) {
      const trigger = triggerSchema.safeParse(flow.trigger);
      if (!trigger.success || trigger.data.type !== "lead_idle") continue;
      const cutoff = new Date(now.getTime() - trigger.data.days * 86_400_000);
      const leads = await prisma.crmLead.findMany({
        where: { clinicId: flow.clinicId, archived: false, converted: false, updatedAt: { lt: cutoff } },
        select: { id: true, updatedAt: true },
        take: 100,
      });
      for (const lead of leads) {
        // Con reingreso, vuelve a entrar solo si hubo movimiento después de su última inscripción.
        if (await this.enroll(flow, flow.clinicId, lead.id, lead.updatedAt)) enrolled += 1;
      }
    }
    // Una inscripción cortada a medio camino vuelve a la cola.
    await prisma.crmFlowRun.updateMany({ where: { status: "running", updatedAt: { lt: new Date(now.getTime() - 15 * 60_000) } }, data: { status: "waiting", nextAt: now } });
    const due = await prisma.crmFlowRun.findMany({ where: { status: "waiting", nextAt: { lte: now } }, orderBy: { nextAt: "asc" }, take: limit, select: { id: true } });
    for (const run of due) await this.advance(run.id);
    return { enrolled, advanced: due.length };
  },
};
