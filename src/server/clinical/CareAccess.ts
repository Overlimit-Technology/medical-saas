/**
 * Una sola regla para abrir la ficha: la ve quien atiende a esa persona (Ley 20.584, art. 13). Quien no la atiende,
 * incluida la administración, elige un motivo: queda registrado, se avisa a quien la atiende y dura unas horas.
 *
 * El permiso de ver lo clínico (`canSeeClinical`) y el PIN se siguen pidiendo aparte: esto se suma, no los reemplaza.
 */
import { prisma } from "@/lib/prisma";
import { CARE_HOURS, NOT_IN_CARE, careReasonLabel, mentalHealthArea, reservedArea, reservedText, type CareReasonKey } from "@/lib/clinical/careReasons";
import { AuditService } from "@/server/audit/AuditService";

export type Viewer = { clinicId: string; userId: string };

export class CareAccessError extends Error {
  readonly status = 403;
  readonly code = NOT_IN_CARE;
  constructor(readonly patientId: string) {
    super("No atiendes a esta persona. Para abrir su ficha, elige un motivo.");
    this.name = "CareAccessError";
  }
}

/** Nota de salud mental que esta persona no puede leer. Un motivo tampoco la abre. */
export class ReservedNoteError extends Error {
  readonly status = 403;
  readonly code = "RESERVED_NOTE";
  constructor(readonly area: string) {
    super(reservedText(area));
    this.name = "ReservedNoteError";
  }
}

export type CareState = {
  allowed: boolean;
  /** «care»: la atiende. «reason»: abrió con un motivo que todavía vale. */
  via: "care" | "reason" | null;
  reason: string | null;
  until: string | null;
};

const REASON = "REASON";
const HOURS_MS = CARE_HOURS * 60 * 60 * 1000;

/** El visor de imágenes hace cientos de pedidos seguidos: el sí se recuerda un minuto (el no, nunca). */
const TRUST_MS = 60_000;
const trusted = new Map<string, number>();
const keyOf = (v: Viewer, patientId: string) => `${v.clinicId}|${v.userId}|${patientId}`;

/** ¿Tiene o tuvo citas, atenciones o fichas con esta persona? */
async function attends(viewer: Viewer, patientId: string) {
  const mine = { clinicId: viewer.clinicId, patientId, doctorId: viewer.userId };
  const [appointment, visit, record] = await Promise.all([
    prisma.appointment.findFirst({ where: { ...mine, status: { not: "CANCELLED" } }, select: { id: true } }),
    prisma.clinicalVisit.findFirst({ where: mine, select: { id: true } }),
    prisma.clinicalRecord.findFirst({ where: mine, select: { id: true } }),
  ]);
  return Boolean(appointment || visit || record);
}

export async function careOf(viewer: Viewer, patientId: string): Promise<CareState> {
  if (await attends(viewer, patientId)) return { allowed: true, via: "care", reason: null, until: null };
  const open = await prisma.clinicalAccessLog.findFirst({
    where: { clinicId: viewer.clinicId, patientId, userId: viewer.userId, action: REASON, occurredAt: { gt: new Date(Date.now() - HOURS_MS) } },
    orderBy: { occurredAt: "desc" },
    select: { resource: true, occurredAt: true },
  });
  if (!open) return { allowed: false, via: null, reason: null, until: null };
  return { allowed: true, via: "reason", reason: careReasonLabel(open.resource), until: new Date(open.occurredAt.getTime() + HOURS_MS).toISOString() };
}

/** Corta con `CareAccessError` si esta persona no puede leer la ficha del paciente. */
export async function requireCareAccess(viewer: Viewer, patientId: string): Promise<void> {
  const key = keyOf(viewer, patientId);
  if ((trusted.get(key) ?? 0) > Date.now()) return;
  if (!(await careOf(viewer, patientId)).allowed) throw new CareAccessError(patientId);
  if (trusted.size > 2000) trusted.clear();
  trusted.set(key, Date.now() + TRUST_MS);
}

/** Lo mínimo del profesional para saber si su nota es de salud mental. */
export const AUTHOR_AREA = { doctorProfile: { select: { specialty: true, profession: { select: { slug: true, name: true } } } } } as const;

/** Para leer o agregar algo a una atención: atender a la persona y, si es de salud mental, poder leerla. */
export async function requireCareOfVisit(viewer: Viewer, visitId: string): Promise<void> {
  const visit = await prisma.clinicalVisit.findFirst({
    where: { id: visitId, clinicId: viewer.clinicId },
    select: { patientId: true, doctorId: true, attentionSnapshot: true, doctor: { select: AUTHOR_AREA } },
  });
  // Si no existe, el servicio responde con su propio mensaje.
  if (!visit) return;
  await requireCareAccess(viewer, visit.patientId);
  const area = (await reservedFor(viewer, visit.patientId))(visit);
  if (area) throw new ReservedNoteError(area);
}

/** Quienes atienden a la persona: la última atención y la cita más cercana. Sirve para avisarles. */
async function careTeam(clinicId: string, patientId: string) {
  const [visit, next, last] = await Promise.all([
    prisma.clinicalVisit.findFirst({ where: { clinicId, patientId }, orderBy: { startedAt: "desc" }, select: { doctorId: true } }),
    prisma.appointment.findFirst({ where: { clinicId, patientId, status: { in: ["SCHEDULED", "CONFIRMED"] }, startAt: { gte: new Date() } }, orderBy: { startAt: "asc" }, select: { doctorId: true } }),
    prisma.appointment.findFirst({ where: { clinicId, patientId, status: "COMPLETED" }, orderBy: { startAt: "desc" }, select: { doctorId: true } }),
  ]);
  return Array.from(new Set([visit?.doctorId, next?.doctorId, last?.doctorId].filter((id): id is string => Boolean(id))));
}

/** Abre la ficha con un motivo. El registro es lo que da el acceso: si no se puede guardar, no se abre. */
export async function openWithReason(viewer: Viewer, patientId: string, reason: CareReasonKey, req?: Request): Promise<CareState> {
  const patient = await prisma.patient.findFirst({ where: { id: patientId, clinicId: viewer.clinicId }, select: { firstName: true, lastName: true } });
  if (!patient) throw new Error("Paciente no encontrado.");
  const current = await careOf(viewer, patientId);
  if (current.via === "care") return current;
  const forwarded = req?.headers.get("x-forwarded-for");
  await prisma.clinicalAccessLog.create({
    data: {
      clinicId: viewer.clinicId,
      patientId,
      userId: viewer.userId,
      action: REASON,
      resource: reason,
      ip: (forwarded?.split(",")[0] ?? req?.headers.get("x-real-ip") ?? "").trim().slice(0, 64) || null,
      userAgent: req?.headers.get("user-agent")?.slice(0, 200) ?? null,
    },
  });
  const name = `${patient.firstName} ${patient.lastName}`.trim();
  const label = careReasonLabel(reason);
  await AuditService.record(
    {
      clinicId: viewer.clinicId,
      actorId: viewer.userId,
      module: "ficha",
      action: "record_opened_with_reason",
      entityType: "patient",
      entityId: patientId,
      summary: `Abrió la ficha de ${name} sin atenderle. Motivo: ${label}`,
      security: true,
    },
    req,
  );
  await tellCareTeam(viewer, patientId, "Abrieron la ficha de tu paciente", (who) => `${who} abrió la ficha de ${name}. Motivo: ${label}.`);
  return careOf(viewer, patientId);
}

/** Avisa que se descargaron los datos de su paciente, también a quien escribió las notas que no van en el archivo. */
export async function tellExported(viewer: Viewer, patientId: string, patient: string, reservedAuthors: string[]) {
  const pending = reservedAuthors.length ? " Las notas de salud mental no van: si la persona las pide, las entrega quien las escribió." : "";
  await tellCareTeam(viewer, patientId, "Descargaron los datos de tu paciente", (who) => `${who} descargó los datos de ${patient} para entregárselos.${pending}`, reservedAuthors);
}

async function tellCareTeam(viewer: Viewer, patientId: string, title: string, message: (who: string) => string, also: string[] = []) {
  try {
    const to = Array.from(new Set([...(await careTeam(viewer.clinicId, patientId)), ...also])).filter((id) => id !== viewer.userId);
    if (!to.length) return;
    const who = await prisma.user.findUnique({ where: { id: viewer.userId }, select: { email: true, profile: { select: { firstName: true, lastName: true } } } });
    const name = `${who?.profile?.firstName ?? ""} ${who?.profile?.lastName ?? ""}`.trim() || who?.email || "Alguien del equipo";
    await prisma.internalAlert.create({
      data: {
        clinicId: viewer.clinicId,
        createdById: viewer.userId,
        eventType: "CUSTOM",
        title,
        message: message(name),
        referenceType: "PATIENT",
        referenceId: patientId,
        recipients: { create: to.map((userId) => ({ userId, deliveryStatus: "SKIPPED" as const })) },
      },
    });
  } catch (error) {
    console.error("[ficha] no se pudo avisar a quien atiende", error instanceof Error ? error.message : error);
  }
}

/**
 * Notas de salud mental: las lee quien las escribió y quien atiende a esa persona en salud mental. Un motivo no las
 * abre, tampoco a la administración.
 */
export async function reservedFor(viewer: Viewer, patientId: string) {
  const profile = await prisma.doctorProfile.findUnique({
    where: { userId: viewer.userId },
    select: { specialty: true, profession: { select: { slug: true, name: true } } },
  });
  const team = Boolean(mentalHealthArea(profile)) && (await attends(viewer, patientId));
  /** El área reservada que esta persona no puede leer, o null si puede leer la nota. */
  return (note: Parameters<typeof reservedArea>[0] & { doctorId: string }): string | null => {
    const area = reservedArea(note);
    return area && !team && note.doctorId !== viewer.userId ? area : null;
  };
}
