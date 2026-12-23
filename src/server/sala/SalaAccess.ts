/**
 * Rediseño fase 4 · Quién puede abrir la ficha de quién en la sala de kinesiología.
 *
 * - El PIN abre solo a los pacientes asignados a esa persona.
 * - Nadie se autoriza a sí mismo: un reemplazo lo aprueba el profesional asignado, un administrador o alguien con el
 *   permiso «Autorizar reemplazos», siempre con su propio PIN (la cuenta abierta en el computador no basta).
 * - Un administrador sí puede aprobar el suyo; queda destacado en el historial y se avisa al profesional asignado.
 * - Sin nadie que autorice: acceso limitado (registrar la sesión de hoy y ver alergias y contraindicaciones).
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { addDaysToDateString, chileDateString, chileStartOfDay } from "@/lib/chileTime";
import { hasPermission } from "@/lib/permissions";
import { isKine } from "@/lib/sala-kine/salaKine";
import { DoctorsService } from "@/server/doctors/DoctorsService";
import { AuditService } from "@/server/audit/AuditService";
import { notifyClinicAdmins } from "@/server/notifications/adminNotice";
import { verifyPinOf } from "@/server/clinical/clinicalPin";

export class SalaError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly code?: "REPLACEMENT_NEEDED" | "SALA_LOCKED",
  ) {
    super(message);
  }
}

export const personName = (u: { email: string; profile?: { firstName: string | null; lastName: string | null } | null } | null | undefined) =>
  u ? `${u.profile?.firstName ?? ""} ${u.profile?.lastName ?? ""}`.trim() || u.email : "Alguien del equipo";

const person = { select: { id: true, email: true, role: true, isSuperAdmin: true, permissions: true, clinicalPinSetAt: true, profile: { select: { firstName: true, lastName: true } } } } as const;

export function todayRange(now = new Date()) {
  const day = chileDateString(now);
  return { gte: chileStartOfDay(day), lt: chileStartOfDay(addDaysToDateString(day, 1)) };
}

/** Kinesiólogos de la sede, por profesión o especialidad. Sin ninguno, la sala no abre fichas (no cae a todo el equipo). */
export async function kinesOf(clinicId: string) {
  const doctors = (await DoctorsService.list(clinicId)).map((d) => ({
    id: d.id,
    name: personName(d),
    profession: d.doctorProfile?.profession?.name ?? d.doctorProfile?.specialty ?? null,
  }));
  return doctors.filter((d) => isKine(d.profession));
}

const memberOf = (clinicId: string, id: string) =>
  prisma.user.findFirst({ where: { id, status: "ACTIVE", clinicMemberships: { some: { clinicId, status: "ACTIVE" } } }, ...person });

export const canAuthorize = (u: { role: string; permissions: string[]; isSuperAdmin?: boolean | null }) =>
  hasPermission(u.role, u.permissions, "REEMPLAZOS", u.isSuperAdmin === true);

/** Personas activas de la sede que pueden autorizar un reemplazo. */
export async function authorizersOf(clinicId: string) {
  const rows = await prisma.user.findMany({
    where: { status: "ACTIVE", clinicMemberships: { some: { clinicId, status: "ACTIVE" } }, OR: [{ role: "ADMIN" }, { permissions: { has: "REEMPLAZOS" } }] },
    ...person,
  });
  return rows.map((u) => ({ id: u.id, name: personName(u) }));
}

/** Cita de hoy de la sala. Fuera de eso, la sala no abre nada. */
async function salaAppointment(clinicId: string, appointmentId: string) {
  const [appt, kines] = await Promise.all([
    prisma.appointment.findFirst({
      where: { id: appointmentId, clinicId, startAt: todayRange(), status: { not: "CANCELLED" } },
      select: { id: true, patientId: true, doctorId: true, createdAt: true, createdBy: true, doctor: person, patient: { select: { firstName: true, lastName: true } } },
    }),
    kinesOf(clinicId),
  ]);
  if (!appt || !kines.some((k) => k.id === appt.doctorId)) throw new SalaError("Esa cita no está en la sala de hoy.", 404);
  return { appt, kines };
}

async function professionalOf(clinicId: string, professionalId: string, kines: Array<{ id: string }>) {
  const u = await memberOf(clinicId, professionalId);
  if (!u || u.role !== "DOCTOR" || !kines.some((k) => k.id === u.id) || !hasPermission(u.role, u.permissions, "CLINICAL_VISITS")) {
    throw new SalaError("Esa persona no puede atender en la sala.", 403);
  }
  return u;
}

/**
 * Una cita creada hoy por alguien sin permiso, para un paciente antiguo que nunca se ha atendido con ese profesional,
 * también pide autorización: si no, bastaría con agendarse al paciente para abrir su historial.
 */
async function bookedToBypass(clinicId: string, appt: { id: string; patientId: string; doctorId: string; createdAt: Date; createdBy: string | null }) {
  if (!appt.createdBy || appt.createdAt < todayRange().gte) return false;
  const creator = await memberOf(clinicId, appt.createdBy);
  if (!creator || canAuthorize(creator)) return false;
  const [others, own] = await Promise.all([
    prisma.clinicalVisit.count({ where: { clinicId, patientId: appt.patientId, doctorId: { not: appt.doctorId } } }),
    prisma.appointment.count({ where: { clinicId, patientId: appt.patientId, doctorId: appt.doctorId, id: { not: appt.id }, createdAt: { lt: todayRange().gte } } }),
  ]);
  return others > 0 && own === 0;
}

export type SalaGrant = {
  mode: "full" | "limited";
  replacementId: string | null;
  appointmentId: string;
  patientId: string;
  professional: { id: string; name: string; pinSetAt: number };
};

export const SalaAccess = {
  /** Qué puede ver esta persona en esta cita, ahora. Se llama al abrir y en cada pedido posterior. */
  async resolve(clinicId: string, appointmentId: string, professionalId: string): Promise<SalaGrant> {
    const { appt, kines } = await salaAppointment(clinicId, appointmentId);
    const pro = await professionalOf(clinicId, professionalId, kines);
    const base = { appointmentId: appt.id, patientId: appt.patientId, professional: { id: pro.id, name: personName(pro), pinSetAt: pro.clinicalPinSetAt?.getTime() ?? 0 } };
    if (appt.doctorId === pro.id && !(await bookedToBypass(clinicId, appt))) return { ...base, mode: "full", replacementId: null };
    const grant = await prisma.salaReplacement.findFirst({
      where: { clinicId, appointmentId: appt.id, patientId: appt.patientId, assignedDoctorId: appt.doctorId, requestedById: pro.id, status: { in: ["APPROVED", "LIMITED"] }, createdAt: todayRange() },
      orderBy: { createdAt: "desc" },
      select: { id: true, status: true },
    });
    if (!grant) throw new SalaError(`Este paciente está con ${personName(appt.doctor)}. Para atenderlo necesitas una autorización.`, 403, "REPLACEMENT_NEEDED");
    return { ...base, mode: grant.status === "APPROVED" ? "full" : "limited", replacementId: grant.id };
  },

  /** Pide atender en lugar del asignado. Se identifica con su PIN; el aviso llega al asignado y a quienes autorizan. */
  async request(input: { clinicId: string; appointmentId: string; professionalId: string; pin: string }, req?: Request) {
    const { appt, kines } = await salaAppointment(input.clinicId, input.appointmentId);
    const pro = await professionalOf(input.clinicId, input.professionalId, kines);
    await verifyPinOf(pro.id, input.clinicId, input.pin);
    try {
      const ready = await this.resolve(input.clinicId, appt.id, pro.id);
      return { id: ready.replacementId, status: ready.mode === "full" ? "APPROVED" : "LIMITED" };
    } catch (error) {
      if (!(error instanceof SalaError) || error.code !== "REPLACEMENT_NEEDED") throw error;
    }
    const where = { clinicId: input.clinicId, appointmentId: appt.id, requestedById: pro.id, status: "PENDING", assignedDoctorId: appt.doctorId, patientId: appt.patientId, createdAt: todayRange() };
    const existing = await prisma.salaReplacement.findFirst({ where, select: { id: true, status: true } });
    if (existing) return existing;
    // Un pedido pendiente de otro día o de otro profesional asignado ya no corre.
    await prisma.salaReplacement.updateMany({ where: { appointmentId: appt.id, requestedById: pro.id, status: "PENDING" }, data: { status: "CLOSED", closedAt: new Date() } });
    let row: { id: string; status: string };
    try {
      row = await prisma.salaReplacement.create({
        data: { clinicId: input.clinicId, appointmentId: appt.id, patientId: appt.patientId, requestedById: pro.id, assignedDoctorId: appt.doctorId },
        select: { id: true, status: true },
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
      return prisma.salaReplacement.findFirstOrThrow({ where, select: { id: true, status: true } });
    }
    const patient = `${appt.patient.firstName} ${appt.patient.lastName}`.trim();
    const to = [appt.doctorId, ...(await authorizersOf(input.clinicId)).map((a) => a.id)].filter((id) => id !== pro.id);
    await tell(input.clinicId, pro.id, to, "Piden atender en tu lugar", `${personName(pro)} pide atender hoy a ${patient}, que está con ${personName(appt.doctor)}. Revisa y decide con tu PIN.`, row.id);
    await AuditService.record({ clinicId: input.clinicId, actorId: pro.id, module: "ficha", action: "replacement_requested", entityType: "appointment", entityId: appt.id, summary: `Pidió atender a ${patient} en lugar de ${personName(appt.doctor)}`, security: true }, req);
    return row;
  },

  /** Pedido con los nombres, para la sala y para la pantalla del celular. */
  async read(clinicId: string, id: string) {
    const r = await prisma.salaReplacement.findFirst({ where: { id, clinicId } });
    if (!r) throw new SalaError("Pedido no encontrado.", 404);
    const [appt, users] = await Promise.all([
      prisma.appointment.findFirst({ where: { id: r.appointmentId, clinicId }, select: { startAt: true, doctorId: true, patientId: true, status: true, patient: { select: { firstName: true, lastName: true } } } }),
      prisma.user.findMany({ where: { id: { in: [r.requestedById, r.assignedDoctorId, r.decidedById ?? ""] } }, ...person }),
    ]);
    const name = (uid: string | null) => (uid ? personName(users.find((u) => u.id === uid)) : null);
    const today = todayRange();
    const live = Boolean(appt && appt.status !== "CANCELLED" && appt.doctorId === r.assignedDoctorId && appt.patientId === r.patientId && r.createdAt >= today.gte);
    return {
      id: r.id,
      status: live || r.status !== "PENDING" ? r.status : "EXPIRED",
      requestedById: r.requestedById,
      assignedDoctorId: r.assignedDoctorId,
      appointmentId: r.appointmentId,
      patient: appt ? `${appt.patient.firstName} ${appt.patient.lastName}`.trim() : "Paciente",
      startAt: appt?.startAt.toISOString() ?? null,
      requestedBy: name(r.requestedById)!,
      assigned: name(r.assignedDoctorId)!,
      decidedBy: name(r.decidedById),
    };
  },

  /** Aprueba o rechaza. `approverId` es quien pone su PIN: su cuenta en el celular o la persona presente en la sala. */
  async decide(input: { clinicId: string; id: string; approverId: string; pin: string; approve: boolean }, req?: Request) {
    const r = await this.read(input.clinicId, input.id);
    if (r.status !== "PENDING") throw new SalaError(r.status === "EXPIRED" ? "Este pedido ya no corre: la cita cambió o es de otro día." : "Este pedido ya fue resuelto.", 409);
    const approver = await memberOf(input.clinicId, input.approverId);
    if (!approver || !(approver.id === r.assignedDoctorId || canAuthorize(approver))) throw new SalaError("No puedes autorizar este reemplazo.", 403);
    const self = approver.id === r.requestedById;
    if (self && approver.role !== "ADMIN" && approver.isSuperAdmin !== true) throw new SalaError("No puedes autorizar tu propio reemplazo. Tiene que hacerlo otra persona.", 403);
    await verifyPinOf(approver.id, input.clinicId, input.pin);
    const done = await prisma.salaReplacement.updateMany({ where: { id: r.id, status: "PENDING" }, data: { status: input.approve ? "APPROVED" : "REJECTED", decidedById: approver.id, decidedAt: new Date() } });
    if (!done.count) throw new SalaError("Este pedido ya fue resuelto.", 409);
    const verb = input.approve ? "autorizó" : "no autorizó";
    await AuditService.record(
      {
        clinicId: input.clinicId,
        actorId: approver.id,
        module: "ficha",
        action: input.approve ? (self ? "replacement_self_approved" : "replacement_approved") : "replacement_rejected",
        entityType: "appointment",
        entityId: r.appointmentId,
        summary: `${self ? "⚠ Se autorizó a sí mismo como administrador: " : ""}${input.approve ? "Autorizó" : "No autorizó"} que ${r.requestedBy} atienda a ${r.patient} en lugar de ${r.assigned}`,
        security: true,
      },
      req,
    );
    await tell(input.clinicId, approver.id, [r.requestedById, r.assignedDoctorId].filter((id) => id !== approver.id), input.approve ? "Reemplazo autorizado" : "Reemplazo no autorizado", `${personName(approver)} ${verb} que ${r.requestedBy} atienda hoy a ${r.patient}, que está con ${r.assigned}.`, r.id);
    return { status: input.approve ? "APPROVED" : "REJECTED" };
  },

  /** Nadie puede autorizar y el paciente está ahí: abre solo la sesión de hoy y avisa a la administración. */
  async proceedLimited(input: { clinicId: string; id: string; pin: string }, req?: Request) {
    const r = await this.read(input.clinicId, input.id);
    if (r.status !== "PENDING") throw new SalaError("Este pedido ya fue resuelto.", 409);
    await verifyPinOf(r.requestedById, input.clinicId, input.pin);
    const done = await prisma.salaReplacement.updateMany({ where: { id: r.id, status: "PENDING" }, data: { status: "LIMITED", decidedAt: new Date() } });
    if (!done.count) throw new SalaError("Este pedido ya fue resuelto.", 409);
    await AuditService.record({ clinicId: input.clinicId, actorId: r.requestedById, module: "ficha", action: "replacement_without_authorization", entityType: "appointment", entityId: r.appointmentId, summary: `Atendió sin autorización a ${r.patient}, que está con ${r.assigned}. No vio el historial.`, security: true }, req);
    await notifyClinicAdmins({ clinicId: input.clinicId, title: "Atención sin autorización en la sala", message: `${r.requestedBy} atiende hoy a ${r.patient}, que está con ${r.assigned}, porque nadie pudo autorizarlo. Solo ve alergias y contraindicaciones. Revísalo.`, dedupeKey: `sala-limited-${r.id}`, referenceType: "SALA_REPLACEMENT", referenceId: r.id, href: `/sala-kine/reemplazo/${r.id}`, email: false });
    await tell(input.clinicId, r.requestedById, [r.assignedDoctorId], "Atendieron a tu paciente", `${r.requestedBy} atiende hoy a ${r.patient} sin autorización, porque nadie estaba disponible. No ve el historial.`, r.id);
    return { appointmentId: r.appointmentId, professionalId: r.requestedById };
  },

  async finish(replacementId: string | null) {
    if (replacementId) await prisma.salaReplacement.updateMany({ where: { id: replacementId, status: { in: ["APPROVED", "LIMITED"] } }, data: { status: "CLOSED", closedAt: new Date() } });
  },

  /**
   * La puerta de atrás: cambiar el profesional (o el paciente) de una cita de hoy de la sala desde la Agenda exige el
   * mismo permiso. Si no, bastaría la cuenta abierta en el computador.
   */
  async assertCanReassign(session: { userId: string; clinicId: string; role: string; permissions: string[]; isSuperAdmin?: boolean }, where: { id: string } | { groupSessionId: string }, change: { doctorId?: string; patientId?: string; startAt?: Date }) {
    if (change.doctorId === undefined && change.patientId === undefined && change.startAt === undefined) return;
    if (hasPermission(session.role, session.permissions, "REEMPLAZOS", session.isSuperAdmin === true)) return;
    const rows = await prisma.appointment.findMany({ where: { ...where, clinicId: session.clinicId }, select: { doctorId: true, patientId: true, startAt: true } });
    const range = todayRange();
    const inToday = (d: Date) => d >= range.gte && d < range.lt;
    const touched = rows.filter(
      (a) =>
        ((change.doctorId !== undefined && change.doctorId !== a.doctorId) || (change.patientId !== undefined && change.patientId !== a.patientId)) &&
        (inToday(a.startAt) || (change.startAt !== undefined && inToday(change.startAt))),
    );
    if (!touched.length) return;
    const kines = new Set((await kinesOf(session.clinicId)).map((k) => k.id));
    if (touched.some((a) => kines.has(a.doctorId) || (change.doctorId !== undefined && kines.has(change.doctorId)))) {
      throw new SalaError("Acceso denegado: para cambiar hoy al profesional de una cita de kinesiología necesitas el permiso «Autorizar reemplazos».", 403);
    }
  },
};

/** Aviso en la campana, sin correo. Un aviso que falla no corta la atención. */
async function tell(clinicId: string, from: string, to: string[], title: string, message: string, referenceId: string) {
  const people = Array.from(new Set(to));
  if (!people.length) return;
  try {
    await prisma.internalAlert.create({
      data: { clinicId, createdById: from, eventType: "CUSTOM", title, message, referenceType: "SALA_REPLACEMENT", referenceId, recipients: { create: people.map((userId) => ({ userId, deliveryStatus: "SKIPPED" as const, deliveryError: "Reemplazo en la sala: solo aviso en la campana." })) } },
    });
  } catch (error) {
    console.error("[sala] no se pudo avisar", error instanceof Error ? error.message : error);
  }
}
