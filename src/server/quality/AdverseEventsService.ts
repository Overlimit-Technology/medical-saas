import { prisma } from "@/lib/prisma";
import { decryptField, encryptField } from "@/server/security/fieldCrypto";
import { AuditService } from "@/server/audit/AuditService";
import { InternalAlertsService } from "@/server/internal-alerts/InternalAlertsService";
import { aeCategoryLabel, aeSeverityLabel, canMove, closeProblem, isUrgentSeverity, summarizeEvents, type AeCategory, type AeSeverity, type AeStatus } from "@/lib/quality/adverseEvents";

/**
 * GC06 · Eventos adversos. La descripción, las acciones inmediatas, el análisis y las medidas van cifrados
 * (pueden traer datos de salud). Cualquiera del equipo notifica; solo Administración ve la lista, analiza y cierra.
 */

export class AdverseEventError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export type AeSession = { clinicId: string; userId: string; role: string };

export type ReportInput = {
  occurredAt: Date;
  category: AeCategory;
  severity: AeSeverity;
  description: string;
  immediateActions?: string | null;
  place?: string | null;
  patientId?: string | null;
  patientInformed?: boolean;
};

/** El registro parte apagado; cada clínica lo enciende en Configuración. */
export async function incidentsEnabled(clinicId: string) {
  const s = await prisma.clinicSettings.findUnique({ where: { clinicId }, select: { incidentsEnabled: true } });
  return s?.incidentsEnabled ?? false;
}

const enc = (v: string | null | undefined) => (v && v.trim() ? encryptField(v.trim()) : null);
const dec = (v: string | null | undefined) => (v ? decryptField(v) : null);

async function nextFolio(clinicId: string) {
  const last = await prisma.adverseEvent.findFirst({ where: { clinicId }, orderBy: { folio: "desc" }, select: { folio: true } });
  return (last?.folio ?? 0) + 1;
}

export class AdverseEventsService {
  static async report(s: AeSession, input: ReportInput, req?: Request) {
    if (input.occurredAt.getTime() > Date.now() + 5 * 60_000) throw new AdverseEventError("La fecha del incidente no puede ser futura.");
    if (input.patientId) {
      const p = await prisma.patient.findFirst({ where: { id: input.patientId, clinicId: s.clinicId }, select: { id: true } });
      if (!p) throw new AdverseEventError("Paciente no encontrado.", 404);
    }
    let created: { id: string; folio: number } | null = null;
    for (let attempt = 0; attempt < 3 && !created; attempt++) {
      try {
        created = await prisma.adverseEvent.create({
          data: {
            clinicId: s.clinicId,
            folio: await nextFolio(s.clinicId),
            occurredAt: input.occurredAt,
            category: input.category,
            severity: input.severity,
            description: encryptField(input.description.trim()),
            immediateActions: enc(input.immediateActions),
            place: input.place?.trim() || null,
            patientId: input.patientId || null,
            patientInformed: input.patientInformed ?? false,
            reportedById: s.userId,
          },
          select: { id: true, folio: true },
        });
      } catch (e) {
        // Dos notificaciones al mismo tiempo pueden pedir el mismo folio: se reintenta.
        if ((e as { code?: string }).code !== "P2002" || attempt === 2) throw e;
      }
    }
    const event = created!;
    await AuditService.record(
      {
        clinicId: s.clinicId,
        actorId: s.userId,
        module: "ficha",
        action: "adverse_event_reported",
        summary: `Anotó el incidente N° ${event.folio} (${aeSeverityLabel(input.severity)} · ${aeCategoryLabel(input.category)})`,
        entityType: "AdverseEvent",
        entityId: event.id,
        security: isUrgentSeverity(input.severity),
      },
      req,
    );
    if (isUrgentSeverity(input.severity)) {
      await InternalAlertsService.createAndDispatch({
        origin: "adverse-event",
        clinicId: s.clinicId,
        actorUserId: s.userId,
        actorRole: s.role,
        title: `Incidente ${aeSeverityLabel(input.severity).toLowerCase()} N° ${event.folio}`,
        message: `Se anotó un incidente ${aeSeverityLabel(input.severity).toLowerCase()} (${aeCategoryLabel(input.category)}). Revísalo en Registro de incidentes.`,
        referenceType: "ADVERSE_EVENT",
        referenceId: event.id,
        targetRoles: ["ADMIN"],
        dispatchEmail: true,
      }).catch(() => undefined);
    }
    return event;
  }

  /** `reportedById`: quien no es administrador solo ve lo que él notificó. */
  static async list(clinicId: string, opts: { from?: Date; to?: Date; status?: AeStatus | null; reportedById?: string | null } = {}) {
    const rows = await prisma.adverseEvent.findMany({
      where: {
        clinicId,
        ...(opts.reportedById ? { reportedById: opts.reportedById } : {}),
        ...(opts.from || opts.to ? { occurredAt: { ...(opts.from ? { gte: opts.from } : {}), ...(opts.to ? { lt: opts.to } : {}) } } : {}),
        ...(opts.status ? { status: opts.status } : {}),
      },
      orderBy: [{ occurredAt: "desc" }],
      take: 500,
      include: { patient: { select: { id: true, firstName: true, lastName: true } }, reportedBy: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } } },
    });
    const items = rows.map((r) => ({
      id: r.id,
      folio: r.folio,
      occurredAt: r.occurredAt.toISOString(),
      reportedAt: r.createdAt.toISOString(),
      category: r.category,
      severity: r.severity,
      status: r.status,
      place: r.place,
      patientInformed: r.patientInformed,
      patient: r.patient ? { id: r.patient.id, name: `${r.patient.firstName} ${r.patient.lastName}`.trim() } : null,
      reportedBy: `${r.reportedBy.profile?.firstName ?? ""} ${r.reportedBy.profile?.lastName ?? ""}`.trim() || r.reportedBy.email,
      description: dec(r.description) ?? "",
      immediateActions: dec(r.immediateActions),
      analysis: dec(r.analysis),
      correctiveActions: dec(r.correctiveActions),
      closedAt: r.closedAt?.toISOString() ?? null,
    }));
    return { items, summary: summarizeEvents(rows) };
  }

  static async update(
    s: AeSession,
    id: string,
    input: { status?: AeStatus; analysis?: string | null; correctiveActions?: string | null; patientInformed?: boolean },
    req?: Request,
  ) {
    const current = await prisma.adverseEvent.findFirst({ where: { id, clinicId: s.clinicId } });
    if (!current) throw new AdverseEventError("Evento no encontrado.", 404);
    const analysis = input.analysis !== undefined ? input.analysis : dec(current.analysis);
    const corrective = input.correctiveActions !== undefined ? input.correctiveActions : dec(current.correctiveActions);
    let status = current.status;
    if (input.status && input.status !== current.status) {
      if (!canMove(current.status, input.status)) throw new AdverseEventError("Ese cambio de estado no está permitido.");
      if (input.status === "CERRADO") {
        const problem = closeProblem({ severity: current.severity, analysis, correctiveActions: corrective });
        if (problem) throw new AdverseEventError(problem);
      }
      status = input.status;
    }
    await prisma.adverseEvent.update({
      where: { id },
      data: {
        status,
        ...(input.analysis !== undefined ? { analysis: enc(input.analysis) } : {}),
        ...(input.correctiveActions !== undefined ? { correctiveActions: enc(input.correctiveActions) } : {}),
        ...(input.patientInformed !== undefined ? { patientInformed: input.patientInformed } : {}),
        ...(status === "CERRADO" && current.status !== "CERRADO" ? { closedAt: new Date(), closedById: s.userId } : {}),
        ...(status !== "CERRADO" && current.status === "CERRADO" ? { closedAt: null, closedById: null } : {}),
      },
    });
    await AuditService.record(
      {
        clinicId: s.clinicId,
        actorId: s.userId,
        module: "ficha",
        action: "adverse_event_updated",
        summary: `Actualizó el incidente N° ${current.folio}${status !== current.status ? ` (${current.status} → ${status})` : ""}`,
        entityType: "AdverseEvent",
        entityId: id,
      },
      req,
    );
    return { ok: true };
  }
}
