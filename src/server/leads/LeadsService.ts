import { prisma } from "@/lib/prisma";
import { FlowEngine } from "@/server/crm/flows/FlowEngine";
import type { Prisma } from "@prisma/client";

function toNumber(v: { toString(): string } | number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  return Number(typeof v === "number" ? v : v.toString());
}

// ─── Columns ─────────────────────────────────────────────────────

/** probability: 0-100; null la deja estimada por la posición de la etapa; undefined no la cambia. */
export type ColumnInput = { name: string; color: string; probability?: number | null };

/** Etapas con que nace un embudo nuevo (y el principal de una sede sin etapas). */
const DEFAULT_STAGES = [
  { name: "Nuevo interesado", color: "#818cf8" },
  { name: "Contactado", color: "#f59e0b" },
  { name: "En conversación", color: "#3b82f6" },
  { name: "Presupuesto enviado", color: "#8b5cf6" },
  { name: "Ganado", color: "#10b981" },
  { name: "Perdido", color: "#ef4444" },
];

const clampProbability = (v: number | null | undefined) =>
  v === undefined ? undefined : v === null || !Number.isFinite(v) ? null : Math.min(100, Math.max(0, Math.round(v)));

/** Mismo criterio que el tablero (leadInsights.isWonColumn): la etapa "Ganado" se reconoce por el nombre. */
const WON_NAME = "ganad";

export class LeadsService {
  static async listColumns(clinicId: string) {
    return prisma.leadColumn.findMany({
      where: { clinicId },
      orderBy: { position: "asc" },
    });
  }

  static async createColumn(clinicId: string, data: ColumnInput & { pipelineId?: string | null }) {
    const pipelineId = data.pipelineId ? await LeadsService.ownPipelineId(clinicId, data.pipelineId) : await LeadsService.ensureDefaultPipeline(clinicId);
    const maxPos = await prisma.leadColumn.aggregate({
      where: { clinicId, pipelineId },
      _max: { position: true },
    });
    return prisma.leadColumn.create({
      data: {
        clinicId,
        pipelineId,
        name: data.name,
        color: data.color,
        probability: clampProbability(data.probability) ?? null,
        position: (maxPos._max.position ?? -1) + 1,
      },
    });
  }

  static async updateColumn(clinicId: string, id: string, data: ColumnInput) {
    return prisma.leadColumn.update({
      where: { id, clinicId },
      data: { name: data.name, color: data.color, probability: clampProbability(data.probability) },
    });
  }

  static async deleteColumn(clinicId: string, id: string) {
    const column = await prisma.leadColumn.findFirst({ where: { id, clinicId }, select: { pipelineId: true } });
    if (!column) throw new Error("Etapa no encontrada.");
    // Los interesados pasan a la primera etapa del mismo embudo.
    const remaining = await prisma.leadColumn.findMany({
      where: { clinicId, pipelineId: column.pipelineId, id: { not: id } },
      orderBy: { position: "asc" },
    });
    if (remaining.length === 0) throw new Error("Debe haber al menos una etapa en el embudo.");
    const fallback = remaining[0];

    await prisma.$transaction([
      prisma.crmLead.updateMany({ where: { clinicId, columnId: id }, data: { columnId: fallback.id } }),
      prisma.leadColumn.delete({ where: { id, clinicId } }),
    ]);

    for (let i = 0; i < remaining.length; i++) {
      await prisma.leadColumn.update({ where: { id: remaining[i].id }, data: { position: i } });
    }
  }

  static async reorderColumns(clinicId: string, orderedIds: string[]) {
    await prisma.$transaction(
      orderedIds.map((id, i) => prisma.leadColumn.update({ where: { id, clinicId }, data: { position: i } })),
    );
  }

  // ─── Embudos (CRM fase 1) ───────────────────────────────────────

  /**
   * Toda sede tiene un embudo principal con al menos una etapa, y toda etapa pertenece a un embudo.
   * Devuelve el id del principal. El camino rápido (lo normal) son dos lecturas; el lento corre una
   * vez por sede, con un candado para que dos pedidos a la vez no creen dos principales.
   */
  static async ensureDefaultPipeline(clinicId: string): Promise<string> {
    const [def, orphans] = await Promise.all([
      prisma.leadPipeline.findFirst({ where: { clinicId, isDefault: true }, select: { id: true } }),
      prisma.leadColumn.count({ where: { clinicId, pipelineId: null } }),
    ]);
    if (def && orphans === 0) return def.id;

    return prisma.$transaction(async (tx) => {
      const lockKey = `lead-pipeline:${clinicId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
      let pipeline =
        (await tx.leadPipeline.findFirst({ where: { clinicId, isDefault: true }, select: { id: true } })) ??
        (await tx.leadPipeline.findFirst({ where: { clinicId }, orderBy: { position: "asc" }, select: { id: true } }));
      if (!pipeline) {
        pipeline = await tx.leadPipeline.create({ data: { clinicId, name: "Embudo principal", position: 0, isDefault: true }, select: { id: true } });
      } else {
        await tx.leadPipeline.update({ where: { id: pipeline.id }, data: { isDefault: true } });
      }
      const pipelineId = pipeline.id;
      // Etapas anteriores a los embudos: al principal.
      await tx.leadColumn.updateMany({ where: { clinicId, pipelineId: null }, data: { pipelineId } });
      const count = await tx.leadColumn.count({ where: { pipelineId } });
      if (count === 0) {
        await tx.leadColumn.createMany({ data: DEFAULT_STAGES.map((d, position) => ({ clinicId, pipelineId, ...d, position })) });
      }
      return pipelineId;
    });
  }

  /** El embudo debe ser de la sede (si no, "no encontrado": no se revela que existe en otra). */
  private static async ownPipelineId(clinicId: string, pipelineId: string) {
    const p = await prisma.leadPipeline.findFirst({ where: { id: pipelineId, clinicId }, select: { id: true } });
    if (!p) throw new Error("Embudo no encontrado.");
    return p.id;
  }

  static async listPipelines(clinicId: string) {
    return prisma.leadPipeline.findMany({
      where: { clinicId },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      select: { id: true, name: true, position: true, isDefault: true, folder: true },
    });
  }

  /** Nuevo embudo con las etapas de otro (nombres, colores y probabilidades) o con las estándar. */
  static async createPipeline(clinicId: string, data: { name: string; copyFromId?: string | null }) {
    const copied = data.copyFromId
      ? await prisma.leadColumn.findMany({
          where: { clinicId, pipelineId: await LeadsService.ownPipelineId(clinicId, data.copyFromId) },
          orderBy: { position: "asc" },
          select: { name: true, color: true, probability: true },
        })
      : [];
    const stages = copied.length ? copied : DEFAULT_STAGES.map((d) => ({ ...d, probability: null as number | null }));
    const max = await prisma.leadPipeline.aggregate({ where: { clinicId }, _max: { position: true } });
    const pipeline = await prisma.leadPipeline.create({
      data: {
        clinicId,
        name: data.name,
        position: (max._max.position ?? -1) + 1,
        columns: { create: stages.map((c, position) => ({ clinicId, name: c.name, color: c.color, probability: c.probability, position })) },
      },
      include: { columns: { orderBy: { position: "asc" } } },
    });
    return {
      pipeline: { id: pipeline.id, name: pipeline.name, position: pipeline.position, isDefault: pipeline.isDefault },
      columns: pipeline.columns.map(LeadsService.mapColumn),
    };
  }

  static async updatePipeline(clinicId: string, id: string, data: { name?: string; isDefault?: boolean; folder?: string | null }) {
    await LeadsService.ownPipelineId(clinicId, id);
    if (data.folder !== undefined) await prisma.leadPipeline.update({ where: { id }, data: { folder: data.folder?.trim().slice(0, 40) || null } });
    if (data.isDefault) {
      // Uno solo es el principal: ahí entran los interesados de eventos e integraciones.
      await prisma.$transaction([
        prisma.leadPipeline.updateMany({ where: { clinicId, id: { not: id } }, data: { isDefault: false } }),
        prisma.leadPipeline.update({ where: { id }, data: { isDefault: true, ...(data.name ? { name: data.name } : {}) } }),
      ]);
      return;
    }
    if (data.name) await prisma.leadPipeline.update({ where: { id }, data: { name: data.name } });
  }

  /** Solo un embudo vacío y que no sea el principal (los interesados nunca se borran de rebote). */
  static async deletePipeline(clinicId: string, id: string) {
    const p = await prisma.leadPipeline.findFirst({ where: { id, clinicId }, select: { isDefault: true } });
    if (!p) throw new Error("Embudo no encontrado.");
    if (p.isDefault) throw new Error("El embudo principal no se puede eliminar. Marca otro como principal primero.");
    const leads = await prisma.crmLead.count({ where: { clinicId, column: { pipelineId: id } } });
    if (leads > 0) throw new Error(`Este embudo tiene ${leads} ${leads === 1 ? "interesado" : "interesados"} (contando archivados). Muévelos a otro embudo antes de eliminarlo.`);
    await prisma.leadPipeline.delete({ where: { id } });
  }

  static mapColumn(c: { id: string; name: string; color: string; position: number; pipelineId: string | null; probability: number | null }) {
    return { id: c.id, name: c.name, color: c.color, position: c.position, pipelineId: c.pipelineId, probability: c.probability };
  }

  // ─── Lead mapping ─────────────────────────────────────────────

  private static mapLead(r: {
    id: string; name: string; company: string; channel: string; phone: string;
    email: string; sector: string; columnId: string; priority: string;
    estimatedBudget: { toString(): string } | number | null; mainNote: string;
    tags: unknown; scrapedData: unknown;
    archived: boolean; converted: boolean; convertedPatientId: string | null;
    followUpDate: Date | null; assignedDoctorId: string | null;
    aiScore?: number | null; aiTemperature?: string | null; aiSummary?: string | null;
    aiNextAction?: string | null; aiScoredAt?: Date | null;
    createdAt: Date; updatedAt: Date;
    notes: { id: string; text: string; createdAt: Date }[];
    messages: { id: string; text: string; direction: string; channel: string; createdAt: Date; attachmentUrl: string | null; attachmentName: string | null }[];
    activities: { id: string; type: string; fromValue: string | null; toValue: string | null; userName: string | null; createdAt: Date }[];
  }) {
    return {
      id: r.id,
      name: r.name,
      company: r.company,
      channel: r.channel,
      phone: r.phone,
      email: r.email,
      sector: r.sector,
      columnId: r.columnId,
      priority: r.priority,
      estimatedBudget: toNumber(r.estimatedBudget),
      mainNote: r.mainNote,
      tags: r.tags as string[],
      scrapedData: r.scrapedData as Record<string, string>,
      archived: r.archived,
      converted: r.converted,
      convertedPatientId: r.convertedPatientId,
      followUpDate: r.followUpDate?.toISOString() ?? null,
      assignedDoctorId: r.assignedDoctorId,
      aiScore: r.aiScore ?? null,
      aiTemperature: (r.aiTemperature ?? null) as "HOT" | "WARM" | "COLD" | null,
      aiSummary: r.aiSummary ?? null,
      aiNextAction: r.aiNextAction ?? null,
      aiScoredAt: r.aiScoredAt?.toISOString() ?? null,
      notes: r.notes.map((n) => ({ id: n.id, text: n.text, createdAt: n.createdAt.toISOString() })),
      messages: r.messages.map((m) => ({
        id: m.id, text: m.text, direction: m.direction, channel: m.channel,
        createdAt: m.createdAt.toISOString(), attachmentUrl: m.attachmentUrl, attachmentName: m.attachmentName,
      })),
      activities: r.activities.map((a) => ({
        id: a.id, type: a.type, fromValue: a.fromValue, toValue: a.toValue,
        userName: a.userName, createdAt: a.createdAt.toISOString(),
      })),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  // ─── Leads ──────────────────────────────────────────────────────

  static async listLeads(clinicId: string, includeArchived = false) {
    const rows = await prisma.crmLead.findMany({
      where: { clinicId, ...(includeArchived ? {} : { archived: false }) },
      include: {
        notes: { orderBy: { createdAt: "desc" } },
        messages: { orderBy: { createdAt: "asc" } },
        activities: { orderBy: { createdAt: "desc" } },
      },
      orderBy: { createdAt: "desc" },
    });

    return rows.map(LeadsService.mapLead);
  }

  static async createLead(clinicId: string, data: {
    name: string;
    company?: string;
    channel: string;
    phone?: string;
    email?: string;
    sector?: string;
    columnId: string;
    priority?: string;
    estimatedBudget?: number | null;
    mainNote?: string;
    tags?: string[];
    assignedDoctorId?: string | null;
    followUpDate?: string | null;
  }, userName?: string) {
    // La etapa debe ser de esta sede (la llave foránea solo revisa que exista).
    const column = await prisma.leadColumn.findFirst({ where: { id: data.columnId, clinicId }, select: { name: true } });
    if (!column) throw new Error("Etapa no encontrada.");
    const lead = await prisma.crmLead.create({
      data: {
        clinicId,
        columnId: data.columnId,
        name: data.name,
        company: data.company ?? "",
        channel: data.channel,
        phone: data.phone ?? "",
        email: data.email ?? "",
        sector: data.sector ?? "",
        priority: data.priority ?? "medium",
        estimatedBudget: data.estimatedBudget ?? null,
        mainNote: data.mainNote ?? "",
        tags: data.tags ?? [],
        assignedDoctorId: data.assignedDoctorId ?? null,
        followUpDate: data.followUpDate ? new Date(data.followUpDate) : null,
        activities: {
          create: {
            type: "created",
            toValue: column.name,
            userName: userName ?? null,
          },
        },
      },
      include: {
        notes: true,
        messages: true,
        activities: { orderBy: { createdAt: "desc" } },
      },
    });

    // Fase 3: los flujos con «Llega un interesado nuevo» o «Entra a una etapa» lo toman enseguida.
    await FlowEngine.emit(clinicId, { type: "lead_created", channel: data.channel }, lead.id);
    await FlowEngine.emit(clinicId, { type: "stage_changed", columnId: data.columnId }, lead.id);
    return LeadsService.mapLead(lead);
  }

  static async updateLead(clinicId: string, id: string, data: {
    name?: string;
    company?: string;
    channel?: string;
    phone?: string;
    email?: string;
    sector?: string;
    columnId?: string;
    priority?: string;
    estimatedBudget?: number | null;
    mainNote?: string;
    tags?: string[];
    assignedDoctorId?: string | null;
    followUpDate?: string | null;
  }, userName?: string) {
    // If columnId changed, record activity
    let movedTo: string | null = null;
    if (data.columnId) {
      const current = await prisma.crmLead.findFirst({
        where: { id, clinicId },
        select: { columnId: true, column: { select: { name: true } } },
      });
      if (current && current.columnId !== data.columnId) {
        const targetCol = await prisma.leadColumn.findFirst({
          where: { id: data.columnId, clinicId },
          select: { name: true },
        });
        if (!targetCol) throw new Error("Etapa no encontrada.");
        movedTo = data.columnId;
        await prisma.crmLeadActivity.create({
          data: {
            leadId: id,
            type: "moved",
            fromValue: current.column.name,
            toValue: targetCol?.name ?? data.columnId,
            userName: userName ?? null,
          },
        });
      }
    }

    const update: Prisma.CrmLeadUpdateInput = {};
    if (data.name !== undefined) update.name = data.name;
    if (data.company !== undefined) update.company = data.company;
    if (data.channel !== undefined) update.channel = data.channel;
    if (data.phone !== undefined) update.phone = data.phone;
    if (data.email !== undefined) update.email = data.email;
    if (data.sector !== undefined) update.sector = data.sector;
    if (data.columnId !== undefined) update.column = { connect: { id: data.columnId } };
    if (data.priority !== undefined) update.priority = data.priority;
    if (data.estimatedBudget !== undefined) update.estimatedBudget = data.estimatedBudget;
    if (data.mainNote !== undefined) update.mainNote = data.mainNote;
    if (data.tags !== undefined) update.tags = data.tags;
    if (data.assignedDoctorId !== undefined) {
      update.assignedDoctor = data.assignedDoctorId
        ? { connect: { id: data.assignedDoctorId } }
        : { disconnect: true };
    }
    if (data.followUpDate !== undefined) {
      update.followUpDate = data.followUpDate ? new Date(data.followUpDate) : null;
    }

    // Etiquetas nuevas, para el disparador «Se agrega una etiqueta» (D-179).
    let addedTags: string[] = [];
    if (data.tags !== undefined) {
      const before = await prisma.crmLead.findFirst({ where: { id, clinicId }, select: { tags: true } });
      const old = new Set((Array.isArray(before?.tags) ? before.tags : []).filter((t): t is string => typeof t === "string").map((t) => t.toLowerCase()));
      addedTags = data.tags.filter((t) => !old.has(t.toLowerCase()));
    }
    const updated = await prisma.crmLead.update({ where: { id, clinicId }, data: update });
    if (movedTo) await FlowEngine.emit(clinicId, { type: "stage_changed", columnId: movedTo }, id);
    for (const tag of addedTags) await FlowEngine.emit(clinicId, { type: "tag_added", tag }, id);
    return updated;
  }

  static async archiveLead(clinicId: string, id: string, userName?: string) {
    await prisma.crmLeadActivity.create({
      data: { leadId: id, type: "archived", userName: userName ?? null },
    });
    return prisma.crmLead.update({ where: { id, clinicId }, data: { archived: true } });
  }

  static async unarchiveLead(clinicId: string, id: string, userName?: string) {
    await prisma.crmLeadActivity.create({
      data: { leadId: id, type: "unarchived", userName: userName ?? null },
    });
    return prisma.crmLead.update({ where: { id, clinicId }, data: { archived: false } });
  }

  static async deleteLead(clinicId: string, id: string) {
    return prisma.crmLead.delete({ where: { id, clinicId } });
  }

  static async convertLead(clinicId: string, id: string, patientId: string, userName?: string) {
    // Pasa a la etapa "Ganado" de su propio embudo. (Antes iba a la última columna de la sede, que en
    // el embudo estándar es "Perdido".) Si el embudo no tiene "Ganado", se queda en su etapa.
    const current = await prisma.crmLead.findFirst({ where: { id, clinicId }, select: { column: { select: { pipelineId: true } } } });
    const lastCol = current?.column.pipelineId
      ? await prisma.leadColumn.findFirst({
          where: { clinicId, pipelineId: current.column.pipelineId, name: { contains: WON_NAME, mode: "insensitive" } },
          orderBy: { position: "asc" },
          select: { id: true, name: true },
        })
      : null;

    await prisma.crmLeadActivity.create({
      data: {
        leadId: id,
        type: "converted",
        toValue: `Paciente ${patientId}`,
        userName: userName ?? null,
      },
    });

    return prisma.crmLead.update({
      where: { id, clinicId },
      data: {
        converted: true,
        convertedPatientId: patientId,
        ...(lastCol ? { columnId: lastCol.id } : {}),
      },
    });
  }

  // ─── Notes ──────────────────────────────────────────────────────

  static async addNote(clinicId: string, leadId: string, text: string) {
    const lead = await prisma.crmLead.findFirst({ where: { id: leadId, clinicId }, select: { id: true } });
    if (!lead) throw new Error("Lead no encontrado.");
    return prisma.crmLeadNote.create({ data: { leadId, text } });
  }

  // ─── Messages ───────────────────────────────────────────────────

  static async addMessage(clinicId: string, leadId: string, data: { text: string; direction: string; channel: string }) {
    const lead = await prisma.crmLead.findFirst({ where: { id: leadId, clinicId }, select: { id: true } });
    if (!lead) throw new Error("Lead no encontrado.");
    const message = await prisma.crmLeadMessage.create({
      data: { leadId, text: data.text, direction: data.direction, channel: data.channel },
    });
    if (data.direction === "inbound") await FlowEngine.emit(clinicId, { type: "message_received", channel: data.channel }, leadId);
    return message;
  }

  // ─── Doctors for assignment ─────────────────────────────────────

  static async listDoctors(clinicId: string) {
    const memberships = await prisma.clinicMembership.findMany({
      where: { clinicId, status: "ACTIVE", user: { role: "DOCTOR", status: "ACTIVE" } },
      select: {
        user: {
          select: {
            id: true,
            name: true,
            doctorProfile: { select: { specialty: true } },
          },
        },
      },
    });
    return memberships.map((m) => ({
      id: m.user.id,
      name: m.user.name ?? "Doctor",
      specialty: m.user.doctorProfile?.specialty ?? null,
    }));
  }

  // ─── Follow-ups ─────────────────────────────────────────────────

  static async getFollowUpAlerts(clinicId: string) {
    const today = new Date();
    today.setHours(23, 59, 59, 999);

    const leads = await prisma.crmLead.findMany({
      where: {
        clinicId,
        archived: false,
        converted: false,
        followUpDate: { lte: today },
      },
      select: {
        id: true,
        name: true,
        phone: true,
        followUpDate: true,
        columnId: true,
      },
      orderBy: { followUpDate: "asc" },
    });

    return leads.map((l) => ({
      id: l.id,
      name: l.name,
      phone: l.phone,
      followUpDate: l.followUpDate!.toISOString(),
      columnId: l.columnId,
    }));
  }

  // ─── Full pipeline data ─────────────────────────────────────────

  static async getFullPipeline(clinicId: string) {
    await LeadsService.ensureDefaultPipeline(clinicId);
    const [pipelines, columns, leads, doctors, followUps] = await Promise.all([
      LeadsService.listPipelines(clinicId),
      LeadsService.listColumns(clinicId),
      LeadsService.listLeads(clinicId),
      LeadsService.listDoctors(clinicId),
      LeadsService.getFollowUpAlerts(clinicId),
    ]);

    const tagSet = new Set<string>();
    for (const lead of leads) {
      for (const tag of lead.tags) tagSet.add(tag);
    }

    return {
      pipelines,
      columns: columns.map(LeadsService.mapColumn),
      leads,
      tags: Array.from(tagSet).sort(),
      doctors,
      followUps,
    };
  }

  // ─── Seed ───────────────────────────────────────────────────────

  /** Para importar: el embudo principal sin crearle etapas (las trae el archivo). */
  private static async ensureDefaultPipelineEmpty(clinicId: string) {
    const def = await prisma.leadPipeline.findFirst({ where: { clinicId, isDefault: true }, select: { id: true } });
    if (def) return def.id;
    const created = await prisma.leadPipeline.create({ data: { clinicId, name: "Embudo principal", position: 0, isDefault: true }, select: { id: true } });
    return created.id;
  }

  static async seed(clinicId: string, data: {
    columns: { name: string; color: string; position: number }[];
    leads: {
      name: string; company: string; channel: string; phone: string; email: string;
      sector: string; columnIndex: number; priority: string; estimatedBudget: number | null;
      mainNote: string; tags: string[];
      notes: { text: string; createdAt: string }[];
      messages: { text: string; direction: string; channel: string; createdAt: string }[];
      createdAt: string; updatedAt: string;
    }[];
  }) {
    await prisma.crmLeadActivity.deleteMany({ where: { lead: { clinicId } } });
    await prisma.crmLeadMessage.deleteMany({ where: { lead: { clinicId } } });
    await prisma.crmLeadNote.deleteMany({ where: { lead: { clinicId } } });
    await prisma.crmLead.deleteMany({ where: { clinicId } });
    await prisma.leadColumn.deleteMany({ where: { clinicId } });
    // Importar reemplaza el CRM entero: queda solo el embudo principal, con las etapas del archivo.
    await prisma.leadPipeline.deleteMany({ where: { clinicId, isDefault: false } });
    const pipelineId = await LeadsService.ensureDefaultPipelineEmpty(clinicId);

    const createdColumns = [];
    for (const col of data.columns) {
      const c = await prisma.leadColumn.create({
        data: { clinicId, pipelineId, name: col.name, color: col.color, position: col.position },
      });
      createdColumns.push(c);
    }

    for (const lead of data.leads) {
      const column = createdColumns[lead.columnIndex];
      if (!column) continue;

      const createdLead = await prisma.crmLead.create({
        data: {
          clinicId,
          columnId: column.id,
          name: lead.name,
          company: lead.company,
          channel: lead.channel,
          phone: lead.phone,
          email: lead.email,
          sector: lead.sector,
          priority: lead.priority,
          estimatedBudget: lead.estimatedBudget,
          mainNote: lead.mainNote,
          tags: lead.tags,
          createdAt: new Date(lead.createdAt),
          updatedAt: new Date(lead.updatedAt),
        },
      });

      if (lead.notes.length > 0) {
        await prisma.crmLeadNote.createMany({
          data: lead.notes.map((n) => ({
            leadId: createdLead.id, text: n.text, createdAt: new Date(n.createdAt),
          })),
        });
      }

      if (lead.messages.length > 0) {
        await prisma.crmLeadMessage.createMany({
          data: lead.messages.map((m) => ({
            leadId: createdLead.id, text: m.text, direction: m.direction, channel: m.channel, createdAt: new Date(m.createdAt),
          })),
        });
      }
    }

    return { columnsCreated: createdColumns.length, leadsCreated: data.leads.length };
  }
}
