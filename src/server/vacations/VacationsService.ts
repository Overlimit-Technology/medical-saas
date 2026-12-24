import type { VacationRequestStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { chileDateString } from "@/lib/chileTime";

/**
 * Vacaciones (sesión 9): tablas propias `VacationRequest` y `VacationLimit` (antes JSON dentro de
 * InternalAlert; la migración 20261113020000 copió lo existente). La API pública de este servicio
 * no cambió, así las pantallas y rutas siguen igual. Las aprobadas bloquean la agenda (B-11).
 */

export type VacationStatus = "pending" | "approved" | "rejected";

export type VacationItem = {
  id: string;
  clinicId: string;
  userId: string;
  userName: string;
  userEmail: string;
  createdAt: string;
  startDate: string;
  endDate: string;
  note: string;
  status: VacationStatus;
};

const DEFAULT_MAX_CONSECUTIVE_DAYS = 15;
const DEFAULT_ANNUAL_DAYS = 15;

const toStatus = (s: VacationRequestStatus): VacationStatus => (s === "APPROVED" ? "approved" : s === "REJECTED" ? "rejected" : "pending");
const fromStatus = (s: VacationStatus): VacationRequestStatus => (s === "approved" ? "APPROVED" : s === "rejected" ? "REJECTED" : "PENDING");

function countBusinessDaysInclusive(startIso: string, endIso: string) {
  const start = new Date(`${startIso}T12:00:00Z`);
  const end = new Date(`${endIso}T12:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return 0;
  let count = 0;
  for (const d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) count++;
  }
  return count;
}

const userSelect = { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } as const;

function toItem(row: {
  id: string;
  clinicId: string;
  createdAt: Date;
  startDate: string;
  endDate: string;
  note: string | null;
  status: VacationRequestStatus;
  user: { id: string; email: string; profile: { firstName: string; lastName: string } | null };
}): VacationItem {
  return {
    id: row.id,
    clinicId: row.clinicId,
    userId: row.user.id,
    userName: row.user.profile ? `${row.user.profile.firstName} ${row.user.profile.lastName}`.trim() : row.user.email,
    userEmail: row.user.email,
    createdAt: row.createdAt.toISOString(),
    startDate: row.startDate,
    endDate: row.endDate,
    note: row.note ?? "",
    status: toStatus(row.status),
  };
}

const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("es-CL", { day: "numeric", month: "short", timeZone: "UTC" });

export class VacationsService {
  static get defaults() {
    return { maxConsecutiveDays: DEFAULT_MAX_CONSECUTIVE_DAYS, annualDays: DEFAULT_ANNUAL_DAYS };
  }

  static async listByClinic(clinicId: string) {
    const rows = await prisma.vacationRequest.findMany({ where: { clinicId }, include: { user: { select: userSelect } }, orderBy: { createdAt: "desc" } });
    return rows.map(toItem);
  }

  static async listOwn(clinicId: string, userId: string) {
    const rows = await prisma.vacationRequest.findMany({ where: { clinicId, userId }, include: { user: { select: userSelect } }, orderBy: { createdAt: "desc" } });
    return rows.map(toItem);
  }

  static async create(input: { clinicId: string; userId: string; startDate: string; endDate: string; note: string }) {
    const row = await prisma.vacationRequest.create({
      data: { clinicId: input.clinicId, userId: input.userId, startDate: input.startDate, endDate: input.endDate, note: input.note || null },
      include: { user: { select: userSelect } },
    });
    return toItem(row);
  }

  static async updateStatus(input: { clinicId: string; requestId: string; status: VacationStatus; reviewerId: string }) {
    const existing = await prisma.vacationRequest.findFirst({ where: { id: input.requestId, clinicId: input.clinicId }, select: { id: true } });
    if (!existing) throw new Error("Solicitud no encontrada.");
    await prisma.vacationRequest.update({
      where: { id: existing.id },
      data: { status: fromStatus(input.status), reviewerId: input.reviewerId, reviewedAt: new Date() },
    });
  }

  static async getMaxConsecutiveDays(clinicId: string, userId: string) {
    const row = await prisma.vacationLimit.findUnique({ where: { clinicId_userId: { clinicId, userId } } });
    return row?.maxConsecutiveDays ?? DEFAULT_MAX_CONSECUTIVE_DAYS;
  }

  static async setMaxConsecutiveDays(input: { clinicId: string; adminUserId: string; userId: string; maxConsecutiveDays: number }) {
    await prisma.vacationLimit.upsert({
      where: { clinicId_userId: { clinicId: input.clinicId, userId: input.userId } },
      create: { clinicId: input.clinicId, userId: input.userId, maxConsecutiveDays: input.maxConsecutiveDays, updatedBy: input.adminUserId },
      update: { maxConsecutiveDays: input.maxConsecutiveDays, updatedBy: input.adminUserId },
    });
  }

  /** Días hábiles pedidos o aprobados que empiezan en el año (las rechazadas no cuentan). */
  static async getUsedDaysInYear(input: { clinicId: string; userId: string; year: number }) {
    const rows = await prisma.vacationRequest.findMany({
      where: { clinicId: input.clinicId, userId: input.userId, status: { not: "REJECTED" }, startDate: { startsWith: String(input.year) } },
      select: { startDate: true, endDate: true },
    });
    return rows.reduce((total, r) => total + countBusinessDaysInclusive(r.startDate, r.endDate), 0);
  }

  static async getVacationSummary(clinicId: string, userId: string) {
    const year = Number(chileDateString(new Date()).slice(0, 4));
    const [usedDays, maxConsecutiveDays] = await Promise.all([this.getUsedDaysInYear({ clinicId, userId, year }), this.getMaxConsecutiveDays(clinicId, userId)]);
    const annualDays = DEFAULT_ANNUAL_DAYS;
    return { year, annualDays, usedDays, availableDays: Math.max(annualDays - usedDays, 0), maxConsecutiveDays };
  }

  static async listTeamWithLimits(clinicId: string) {
    const members = await prisma.clinicMembership.findMany({ where: { clinicId, status: "ACTIVE" }, select: { user: { select: userSelect } } });
    const items = await Promise.all(
      members.map(async ({ user }) => {
        const summary = await this.getVacationSummary(clinicId, user.id);
        return {
          userId: user.id,
          userName: user.profile ? `${user.profile.firstName} ${user.profile.lastName}`.trim() : user.email,
          userEmail: user.email,
          maxConsecutiveDays: summary.maxConsecutiveDays,
          usedDays: summary.usedDays,
          availableDays: summary.availableDays,
          annualDays: summary.annualDays,
        };
      }),
    );
    return items.sort((a, b) => a.userName.localeCompare(b.userName));
  }

  // ── Bloqueo de agenda (B-11) ──────────────────────────────────────────────

  /** Vacaciones aprobadas que tocan el rango de días [from, to] (AAAA-MM-DD, inclusive). */
  static async approvedInRange(clinicId: string, from: string, to: string, db: Pick<typeof prisma, "vacationRequest"> = prisma) {
    return db.vacationRequest.findMany({
      where: { clinicId, status: "APPROVED", startDate: { lte: to }, endDate: { gte: from } },
      select: { userId: true, startDate: true, endDate: true },
    });
  }

  /** Lanza un error de conflicto si el profesional está de vacaciones aprobadas ese día (hora de Chile). */
  static async assertNotOnVacation(clinicId: string, userId: string, startAt: Date, db: Pick<typeof prisma, "vacationRequest"> = prisma) {
    const day = chileDateString(startAt);
    const v = await db.vacationRequest.findFirst({
      where: { clinicId, userId, status: "APPROVED", startDate: { lte: day }, endDate: { gte: day } },
      select: { startDate: true, endDate: true },
    });
    if (v) throw new Error(`Conflicto: el profesional está de vacaciones del ${fmtDay(v.startDate)} al ${fmtDay(v.endDate)}.`);
  }
}
