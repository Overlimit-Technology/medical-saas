import type { Prisma } from "@prisma/client";
import { canRunCampaigns } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { chileDateString } from "@/lib/chileTime";
import { checkGraph, flowInputSchema, graphSchema, triggerSchema, type FlowGraph, type FlowRunLogEntry, type FlowStatus, type FlowTrigger } from "@/lib/crm/flows";
import type { SessionContext } from "@/server/auth/requireSession";
import { AuditService } from "@/server/audit/AuditService";
import { EventError } from "@/server/events/EventsService";
import { graphOf } from "./FlowEngine";

/** Flujos del CRM: crear, editar en el lienzo, activar, pausar, cifras por nodo e historial (D-172, D-177). */

function requireAdmin(s: SessionContext) {
  if (!canRunCampaigns(s)) throw new EventError("Tu cuenta no puede cambiar las automatizaciones. Pídele ese permiso a administración.");
}
const audit = (event: string, s: SessionContext, detail: string) =>
  AuditService.log(event, s.userId, `clinic=${s.clinicId} ${detail}`).catch((e) => console.error("[audit]", e));

export type FlowDto = Awaited<ReturnType<typeof FlowsService.list>>[number];

type Row = Prisma.CrmFlowGetPayload<{ include: { _count: { select: { runs: true } } } }>;
function toDto(f: Row) {
  return {
    id: f.id,
    name: f.name,
    status: f.status as FlowStatus,
    // En borrador el disparador puede venir a medias: se entrega tal cual para editarlo.
    trigger: f.trigger as unknown as FlowTrigger,
    triggerReady: triggerSchema.safeParse(f.trigger).success,
    graph: graphOf(f),
    allowReentry: f.allowReentry,
    enrolled: f.enrolled,
    completed: f.completed,
    failed: f.failed,
    inProgress: f._count.runs,
    updatedAt: f.updatedAt.toISOString(),
  };
}

export class FlowsService {
  static async list(session: SessionContext) {
    const rows = await prisma.crmFlow.findMany({
      where: { clinicId: session.clinicId },
      orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
      include: { _count: { select: { runs: { where: { status: { in: ["waiting", "running"] } } } } } },
    });
    return rows.map(toDto);
  }

  static async get(session: SessionContext, id: string) {
    const f = await prisma.crmFlow.findFirst({
      where: { id, clinicId: session.clinicId },
      include: { _count: { select: { runs: { where: { status: { in: ["waiting", "running"] } } } } } },
    });
    if (!f) throw new EventError("No encontramos la automatización.", "NOT_FOUND");
    return toDto(f);
  }

  /** Últimas inscripciones de un flujo, con el nombre del interesado y su historial. */
  static async runs(session: SessionContext, flowId: string) {
    const own = await prisma.crmFlow.findFirst({ where: { id: flowId, clinicId: session.clinicId }, select: { id: true } });
    if (!own) throw new EventError("No encontramos la automatización.", "NOT_FOUND");
    const rows = await prisma.crmFlowRun.findMany({
      where: { flowId },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { id: true, status: true, step: true, nodeId: true, nextAt: true, log: true, createdAt: true, lead: { select: { id: true, name: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      step: r.step,
      nodeId: r.nodeId,
      nextAt: r.nextAt?.toISOString() ?? null,
      log: (Array.isArray(r.log) ? r.log : []) as FlowRunLogEntry[],
      createdAt: r.createdAt.toISOString(),
      lead: r.lead,
    }));
  }

  /** Cifras por nodo para el lienzo: cuántos pasaron, cuántos fallaron y cuántos esperan ahí. */
  static async stats(session: SessionContext, flowId: string) {
    const own = await prisma.crmFlow.findFirst({ where: { id: flowId, clinicId: session.clinicId }, select: { id: true } });
    if (!own) throw new EventError("No encontramos la automatización.", "NOT_FOUND");
    const rows = await prisma.crmFlowRun.findMany({ where: { flowId }, orderBy: { createdAt: "desc" }, take: 1000, select: { status: true, nodeId: true, log: true } });
    const out: Record<string, { passed: number; failed: number; waiting: number }> = {};
    const at = (id: string) => (out[id] ??= { passed: 0, failed: 0, waiting: 0 });
    for (const r of rows) {
      for (const e of (Array.isArray(r.log) ? r.log : []) as FlowRunLogEntry[]) {
        if (!e.node) continue;
        if (e.ok) at(e.node).passed++;
        else at(e.node).failed++;
      }
      if (r.status === "waiting" && r.nodeId) at(r.nodeId).waiting++;
    }
    at("trigger").passed = rows.length;
    return out;
  }

  static async save(session: SessionContext, id: string | null, raw: unknown) {
    requireAdmin(session);
    const input = flowInputSchema.parse(raw);
    await this.checkRefs(session.clinicId, input.trigger as FlowTrigger, input.graph as FlowGraph);
    const data = {
      name: input.name,
      trigger: input.trigger as unknown as Prisma.InputJsonValue,
      graph: input.graph as unknown as Prisma.InputJsonValue,
      steps: [] as unknown as Prisma.InputJsonValue,
      allowReentry: input.allowReentry,
      updatedBy: session.userId,
    };
    if (id) {
      const own = await prisma.crmFlow.findFirst({ where: { id, clinicId: session.clinicId }, select: { status: true } });
      if (!own) throw new EventError("No encontramos la automatización.", "NOT_FOUND");
      // Un flujo activo solo se guarda si sigue completo (si no, las inscripciones fallarían).
      if (own.status === "active") this.assertReady(input.trigger, input.graph as FlowGraph);
      await prisma.crmFlow.update({ where: { id }, data });
      if (own.status === "active") await this.snapshot(id, input.name, input.trigger, input.graph, session.userId);
      await audit("crm.flow.update", session, `flow=${id}`);
      return { id };
    }
    const created = await prisma.crmFlow.create({ data: { ...data, clinicId: session.clinicId }, select: { id: true } });
    await audit("crm.flow.create", session, `flow=${created.id}`);
    return created;
  }

  private static assertReady(trigger: unknown, graph: FlowGraph) {
    const t = triggerSchema.safeParse(trigger);
    if (!t.success) throw new EventError(t.error.issues[0]?.message ?? "Revisa cuándo empieza.");
    const problem = checkGraph(graph);
    if (problem) throw new EventError(problem);
  }

  /** Activar deja a quien lo activa a cargo: los pasos se hacen en su nombre. */
  static async setStatus(session: SessionContext, id: string, status: FlowStatus) {
    requireAdmin(session);
    const own = await prisma.crmFlow.findFirst({ where: { id, clinicId: session.clinicId }, select: { trigger: true, steps: true, graph: true } });
    if (!own) throw new EventError("No encontramos la automatización.", "NOT_FOUND");
    if (status === "active") {
      const graph = graphOf(own);
      this.assertReady(own.trigger, graph);
      await this.checkRefs(session.clinicId, own.trigger as unknown as FlowTrigger, graph);
    }
    await prisma.crmFlow.update({ where: { id }, data: { status, updatedBy: session.userId } });
    if (status === "active") {
      const f = await prisma.crmFlow.findUnique({ where: { id }, select: { name: true, trigger: true, graph: true, steps: true } });
      if (f) await this.snapshot(id, f.name, f.trigger, graphOf(f), session.userId);
    }
    if (status === "draft") {
      // Volver a borrador detiene las inscripciones en curso.
      await prisma.crmFlowRun.updateMany({ where: { flowId: id, status: { in: ["waiting", "running"] } }, data: { status: "cancelled", nextAt: null } });
    }
    await audit("crm.flow.status", session, `flow=${id} status=${status}`);
  }

  /** Versión del flujo (al activarlo y al guardarlo activo). Se guardan las últimas 30. */
  private static async snapshot(flowId: string, name: string, trigger: unknown, graph: unknown, userId: string) {
    await prisma.crmFlowVersion.create({ data: { flowId, name, trigger: trigger as Prisma.InputJsonValue, graph: graph as Prisma.InputJsonValue, createdBy: userId } });
    const old = await prisma.crmFlowVersion.findMany({ where: { flowId }, orderBy: { createdAt: "desc" }, skip: 30, select: { id: true } });
    if (old.length) await prisma.crmFlowVersion.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  }

  static async versions(session: SessionContext, flowId: string) {
    const own = await prisma.crmFlow.findFirst({ where: { id: flowId, clinicId: session.clinicId }, select: { id: true } });
    if (!own) throw new EventError("No encontramos la automatización.", "NOT_FOUND");
    const rows = await prisma.crmFlowVersion.findMany({ where: { flowId }, orderBy: { createdAt: "desc" }, take: 30 });
    const users = await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.createdBy).filter((x): x is string => Boolean(x)) } }, select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } });
    const nameOf = (id: string | null) => {
      const u = users.find((x) => x.id === id);
      return u ? (u.profile ? `${u.profile.firstName} ${u.profile.lastName}`.trim() : u.email) : null;
    };
    return rows.map((r) => {
      const g = graphSchema.safeParse(r.graph);
      return { id: r.id, name: r.name, trigger: r.trigger as unknown as FlowTrigger, graph: g.success ? (g.data as FlowGraph) : null, by: nameOf(r.createdBy), at: r.createdAt.toISOString() };
    });
  }

  static async duplicate(session: SessionContext, id: string) {
    requireAdmin(session);
    const f = await prisma.crmFlow.findFirst({ where: { id, clinicId: session.clinicId } });
    if (!f) throw new EventError("No encontramos la automatización.", "NOT_FOUND");
    const copy = await prisma.crmFlow.create({
      data: { clinicId: f.clinicId, name: `${f.name} (copia)`.slice(0, 80), status: "draft", trigger: f.trigger as Prisma.InputJsonValue, graph: graphOf(f) as unknown as Prisma.InputJsonValue, steps: [], allowReentry: f.allowReentry, updatedBy: session.userId },
      select: { id: true },
    });
    await audit("crm.flow.duplicate", session, `flow=${id} copy=${copy.id}`);
    return copy;
  }

  /** Analítica de automatizaciones: inscripciones por día (30 días) y los últimos errores. */
  static async analytics(session: SessionContext) {
    const since = new Date(Date.now() - 29 * 86_400_000);
    const runs = await prisma.crmFlowRun.findMany({
      where: { clinicId: session.clinicId, createdAt: { gte: since } },
      select: { createdAt: true, status: true, log: true, flow: { select: { id: true, name: true } }, lead: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 5000,
    });
    const days = Array.from({ length: 30 }, (_, i) => chileDateString(new Date(since.getTime() + i * 86_400_000)));
    const byDay = days.map((day) => ({ day, enrolled: 0, completed: 0, failed: 0 }));
    const idx = new Map(days.map((d, i) => [d, i]));
    for (const r of runs) {
      const i = idx.get(chileDateString(r.createdAt));
      if (i === undefined) continue;
      byDay[i].enrolled++;
      if (r.status === "done") byDay[i].completed++;
      if (r.status === "failed") byDay[i].failed++;
    }
    const errors = runs
      .filter((r) => r.status === "failed")
      .slice(0, 20)
      .map((r) => {
        const log = (Array.isArray(r.log) ? r.log : []) as FlowRunLogEntry[];
        const last = [...log].reverse().find((e) => !e.ok);
        return { flowId: r.flow.id, flow: r.flow.name, lead: r.lead.name, note: last?.note ?? "Error", at: last?.at ?? r.createdAt.toISOString() };
      });
    return { byDay, errors, total: runs.length };
  }

  static async remove(session: SessionContext, id: string) {
    requireAdmin(session);
    const r = await prisma.crmFlow.deleteMany({ where: { id, clinicId: session.clinicId } });
    if (!r.count) throw new EventError("No encontramos la automatización.", "NOT_FOUND");
    await audit("crm.flow.delete", session, `flow=${id}`);
  }

  /** Las etapas, formularios y personas que nombra el flujo tienen que ser de esta sede. */
  private static async checkRefs(clinicId: string, trigger: FlowTrigger, graph: FlowGraph) {
    const columnIds = new Set<string>();
    const userIds = new Set<string>();
    if (trigger.type === "stage_changed" && trigger.columnId) columnIds.add(trigger.columnId);
    for (const n of graph.nodes) {
      if (n.kind === "condition" && n.cond.field === "stage" && n.cond.value) columnIds.add(n.cond.value);
      if (n.kind !== "step") continue;
      const s = n.step as Record<string, unknown>;
      if (s.type === "move" && s.columnId) columnIds.add(String(s.columnId));
      if (s.type === "assign" && s.userId) userIds.add(String(s.userId));
      if (s.type === "task" && s.assignTo) userIds.add(String(s.assignTo));
    }
    if (trigger.type === "form_submitted" && trigger.formId) {
      const f = await prisma.crmForm.findFirst({ where: { id: trigger.formId, clinicId }, select: { id: true } });
      if (!f) throw new EventError("El formulario con el que empieza ya no existe.");
    }
    if (columnIds.size) {
      const n = await prisma.leadColumn.count({ where: { id: { in: Array.from(columnIds) }, clinicId } });
      if (n !== columnIds.size) throw new EventError("Una de las etapas elegidas ya no existe.");
    }
    if (userIds.size) {
      const n = await prisma.clinicMembership.count({ where: { userId: { in: Array.from(userIds) }, clinicId, status: "ACTIVE" } });
      if (n !== userIds.size) throw new EventError("Una de las personas elegidas ya no está en la sede.");
    }
  }
}
