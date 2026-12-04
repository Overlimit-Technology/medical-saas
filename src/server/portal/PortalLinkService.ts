import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { AuditService } from "@/server/audit/AuditService";
import { SelfService, SelfServiceError, allowedActions, selfServiceRules } from "@/server/appointments/SelfService";

/**
 * Portal del paciente (sesión 9). El equipo genera un enlace personal desde la ficha; el paciente
 * lo abre sin cuenta. Guardamos solo el hash del token (si la base se filtra, los enlaces no sirven).
 * El portal muestra lo administrativo (citas, pagos, preferencias). La ficha clínica NO se muestra
 * por enlace: exige identificar al paciente con más fuerza (pendiente, anotado en progreso.md).
 */

const DAYS_VALID = 30;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export class PortalError extends Error {}

const STATUS_LABEL: Record<string, string> = {
  SCHEDULED: "Por confirmar",
  CONFIRMED: "Confirmada",
  COMPLETED: "Atendida",
  CANCELLED: "Cancelada",
  NO_SHOW: "No asistió",
};

export class PortalLinkService {
  /** Crea un enlace nuevo y revoca los anteriores del mismo paciente. Devuelve el token solo esta vez. */
  static async createAccess(input: { clinicId: string; patientId: string; userId: string }) {
    const patient = await prisma.patient.findFirst({ where: { id: input.patientId, clinicId: input.clinicId, isActive: true }, select: { id: true } });
    if (!patient) throw new Error("Paciente no encontrado.");
    const token = randomBytes(32).toString("base64url");
    const now = new Date();
    await prisma.$transaction([
      prisma.patientPortalAccess.updateMany({ where: { patientId: patient.id, revokedAt: null }, data: { revokedAt: now } }),
      prisma.patientPortalAccess.create({
        data: { clinicId: input.clinicId, patientId: patient.id, tokenHash: hash(token), expiresAt: new Date(now.getTime() + DAYS_VALID * 86400000), createdById: input.userId },
      }),
    ]);
    await AuditService.log("portal.access.create", input.userId, `clinic=${input.clinicId} patient=${patient.id}`).catch(() => undefined);
    return { token, expiresAt: new Date(now.getTime() + DAYS_VALID * 86400000).toISOString() };
  }

  static async revoke(input: { clinicId: string; patientId: string; userId: string }) {
    const r = await prisma.patientPortalAccess.updateMany({ where: { clinicId: input.clinicId, patientId: input.patientId, revokedAt: null }, data: { revokedAt: new Date() } });
    await AuditService.log("portal.access.revoke", input.userId, `clinic=${input.clinicId} patient=${input.patientId}`).catch(() => undefined);
    return r.count;
  }

  static async status(clinicId: string, patientId: string) {
    const a = await prisma.patientPortalAccess.findFirst({
      where: { clinicId, patientId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
      select: { expiresAt: true, lastUsedAt: true, createdAt: true },
    });
    return a ? { active: true, expiresAt: a.expiresAt.toISOString(), lastUsedAt: a.lastUsedAt?.toISOString() ?? null } : { active: false, expiresAt: null, lastUsedAt: null };
  }

  /** Resuelve el token o lanza PortalError (sin decir si existió, para no dar pistas). */
  static async resolve(token: string) {
    if (!token || token.length < 20) throw new PortalError("Este enlace no es válido. Pide uno nuevo en la clínica.");
    const a = await prisma.patientPortalAccess.findUnique({ where: { tokenHash: hash(token) }, select: { id: true, clinicId: true, patientId: true, expiresAt: true, revokedAt: true } });
    if (!a || a.revokedAt || a.expiresAt <= new Date()) throw new PortalError("Este enlace no es válido o ya venció. Pide uno nuevo en la clínica.");
    await prisma.patientPortalAccess.update({ where: { id: a.id }, data: { lastUsedAt: new Date() } });
    return a;
  }

  static async summary(token: string) {
    const a = await this.resolve(token);
    const now = new Date();
    const [patient, clinic, settings, upcoming, past, pendingPayments, rules] = await Promise.all([
      prisma.patient.findUnique({ where: { id: a.patientId }, select: { firstName: true, lastName: true, email: true, phone: true, communicationsConsent: true } }),
      prisma.clinic.findUnique({ where: { id: a.clinicId }, select: { name: true, phone: true, address: true } }),
      prisma.clinicSettings.findUnique({ where: { clinicId: a.clinicId }, select: { bookingKey: true, bookingEnabled: true } }),
      prisma.appointment.findMany({
        where: { patientId: a.patientId, clinicId: a.clinicId, startAt: { gte: now }, status: { in: ["SCHEDULED", "CONFIRMED"] } },
        orderBy: { startAt: "asc" },
        take: 10,
        select: { id: true, startAt: true, endAt: true, status: true, doctor: { select: { profile: { select: { firstName: true, lastName: true } } } } },
      }),
      prisma.appointment.findMany({
        where: { patientId: a.patientId, clinicId: a.clinicId, startAt: { lt: now } },
        orderBy: { startAt: "desc" },
        take: 10,
        select: { id: true, startAt: true, status: true, doctor: { select: { profile: { select: { firstName: true, lastName: true } } } } },
      }),
      prisma.paymentHistory.aggregate({ _sum: { amount: true }, _count: { _all: true }, where: { status: "PENDING", patientTreatment: { patientId: a.patientId, patient: { clinicId: a.clinicId } } } }),
      selfServiceRules(a.clinicId),
    ]);
    await AuditService.log("portal.view", `paciente:${a.patientId}`, `clinic=${a.clinicId}`).catch(() => undefined);
    const doc = (d: { profile: { firstName: string; lastName: string } | null }) => (d.profile ? `${d.profile.firstName} ${d.profile.lastName}`.trim() : "Profesional");
    return {
      patient: { firstName: patient?.firstName ?? "", email: patient?.email ?? null, phone: patient?.phone ?? null, communicationsConsent: patient?.communicationsConsent ?? null },
      clinic: { name: clinic?.name ?? "", phone: clinic?.phone ?? null, address: clinic?.address ?? null, bookingUrl: settings?.bookingEnabled && settings.bookingKey ? `/reservar/${settings.bookingKey}` : null },
      upcoming: upcoming.map((x) => ({
        id: x.id,
        startAt: x.startAt.toISOString(),
        endAt: x.endAt.toISOString(),
        status: x.status,
        statusLabel: STATUS_LABEL[x.status] ?? x.status,
        doctorName: doc(x.doctor),
        // PA15: plazos de la sede (Configuración › Mensajería).
        ...(() => {
          const allowed = allowedActions(x, rules, now);
          return { canChange: allowed.confirm, canConfirm: allowed.confirm, canCancel: allowed.cancel, canReschedule: allowed.reschedule };
        })(),
      })),
      rules: { cancelHours: rules.cancelHours, rescheduleHours: rules.rescheduleHours },
      past: past.map((x) => ({ id: x.id, startAt: x.startAt.toISOString(), status: x.status, statusLabel: STATUS_LABEL[x.status] ?? x.status, doctorName: doc(x.doctor) })),
      payments: { pendingCount: pendingPayments._count._all, pendingAmount: Number(pendingPayments._sum.amount ?? 0) },
    };
  }

  /** PA15: confirmar, cancelar o cambiar la hora con las reglas comunes (`SelfService`). Lanza SelfServiceError. */
  static async changeAppointment(
    token: string,
    appointmentId: string,
    action: "confirmar" | "cancelar" | "reagendar",
    input: { newStartAt?: string; doctorId?: string | null } = {},
    meta: { ip?: string | null; userAgent?: string | null; origin?: string } = {},
  ) {
    const a = await this.resolve(token);
    const scope = { clinicId: a.clinicId, patientId: a.patientId };
    if (action === "confirmar") return SelfService.confirm(scope, appointmentId, "link", meta);
    if (action === "cancelar") return SelfService.cancel(scope, appointmentId, "link", meta);
    if (!input.newStartAt) throw new SelfServiceError("Elige la hora nueva.");
    return SelfService.reschedule(scope, appointmentId, { newStartAt: input.newStartAt, doctorId: input.doctorId ?? null }, "link", meta);
  }

  /** PA15: horas libres para mover una cita propia. */
  static async slots(token: string, appointmentId: string, options: { fromDate?: string; doctorId?: string | null } = {}) {
    const a = await this.resolve(token);
    return SelfService.slots({ clinicId: a.clinicId, patientId: a.patientId }, appointmentId, options);
  }

  static async setConsent(token: string, value: boolean) {
    const a = await this.resolve(token);
    await prisma.patient.update({ where: { id: a.patientId }, data: { communicationsConsent: value, communicationsConsentAt: new Date() } });
    await AuditService.log("portal.consent", `paciente:${a.patientId}`, `clinic=${a.clinicId} valor=${value}`).catch(() => undefined);
  }
}
