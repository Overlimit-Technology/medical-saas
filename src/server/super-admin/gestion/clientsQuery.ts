import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getPlatformAiSettings } from "@/server/ai/usage";
import { buildAiQuotaDto, usageByClinic } from "./aiQuery";
import { daysOverdue, effectiveBillingDay, periodOf, periodStart, projectedNextDueDate, shiftPeriod } from "./billingCalc";
import { deriveClientStatus, statusFilterWhere, trialDaysLeft, type ClientStatusFilter } from "./clientStatus";
import type {
  ActivityRowDto,
  ClientListDto,
  ClientProfileDto,
  ClientRowDto,
  ModuleRowDto,
  NextChargeDto,
  PaymentMethod,
} from "./dto";
import { SQL_FOLD_FROM, SQL_FOLD_TO, foldSearchText, normalizeRutQuery, permissionModuleRows } from "./clientsCalc";
import { GestionError } from "./errors";

// Lecturas de clientes (sedes) para el panel de gestion: listado paginado, ficha, modulos y actividad.

const num = (v: Prisma.Decimal | number | null | undefined) => (v === null || v === undefined ? null : Number(v));

export type ClientSearchParams = { q: string; estado: ClientStatusFilter; page: number; pageSize: number };

const escapeLike = (v: string) => v.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Busca por nombre, ciudad (sin distinguir tildes ni mayusculas) o RUT (sin puntos ni guion). Se resuelve con SQL
 * (translate/regexp_replace) para no depender de la extension unaccent, y devuelve un filtro por id.
 */
async function searchWhere(q: string): Promise<Prisma.ClinicWhereInput> {
  const text = q.trim();
  if (!text) return {};
  const folded = `%${escapeLike(foldSearchText(text))}%`;
  const rut = normalizeRutQuery(text);
  const rutLike = rut ? `%${escapeLike(rut)}%` : null;
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Clinic"
    WHERE translate(lower(name), ${SQL_FOLD_FROM}, ${SQL_FOLD_TO}) LIKE ${folded}
       OR translate(lower(city), ${SQL_FOLD_FROM}, ${SQL_FOLD_TO}) LIKE ${folded}
       OR translate(lower(coalesce("taxId", '')), ${SQL_FOLD_FROM}, ${SQL_FOLD_TO}) LIKE ${folded}
       OR (${rutLike}::text IS NOT NULL AND regexp_replace(lower(coalesce("taxId", '')), '[.[:space:]-]', '', 'g') LIKE ${rutLike})`;
  return { id: { in: rows.map((r) => r.id) } };
}

type OpenCharge = { id: string; clinicId: string; dueDate: Date; amount: Prisma.Decimal; status: "PENDING" | "OVERDUE" };

/**
 * Proximo cobro: el pendiente/vencido mas antiguo; si no hay y paga, proyectado desde el mes siguiente al ultimo periodo
 * que ya tiene cobro (un mes pagado no se vuelve a proyectar); en prueba, fin de la prueba.
 */
export function buildNextCharge(
  clinic: {
    billingStatus: "TRIAL" | "ACTIVE" | "PAST_DUE" | "CANCELED";
    isActive: boolean;
    monthlyPrice: number | null;
    billingDay: number | null;
    subscriptionStartedAt: Date | null;
    trialEndsAt: Date | null;
  },
  open: OpenCharge | undefined,
  now: Date,
  lastChargedPeriod: string | null = null
): NextChargeDto {
  if (open) {
    return {
      chargeId: open.id,
      dueDate: open.dueDate.toISOString(),
      amount: Number(open.amount),
      status: open.status,
      projected: false,
      daysOverdue: daysOverdue(open.dueDate, now),
    };
  }
  if (clinic.billingStatus === "TRIAL") {
    return clinic.trialEndsAt
      ? { chargeId: null, dueDate: clinic.trialEndsAt.toISOString(), amount: clinic.monthlyPrice ?? 0, status: null, projected: true, daysOverdue: null }
      : null;
  }
  if ((clinic.billingStatus === "ACTIVE" || clinic.billingStatus === "PAST_DUE") && clinic.isActive && (clinic.monthlyPrice ?? 0) > 0) {
    return {
      chargeId: null,
      dueDate: projectedNextDueDate(effectiveBillingDay(clinic), now, lastChargedPeriod).toISOString(),
      amount: clinic.monthlyPrice ?? 0,
      status: null,
      projected: true,
      daysOverdue: null,
    };
  }
  return null;
}

async function openChargesFor(clinicIds: string[]): Promise<Map<string, OpenCharge>> {
  if (!clinicIds.length) return new Map();
  const rows = await prisma.subscriptionCharge.findMany({
    where: { clinicId: { in: clinicIds }, status: { in: ["PENDING", "OVERDUE"] } },
    orderBy: { dueDate: "asc" },
    select: { id: true, clinicId: true, dueDate: true, amount: true, status: true },
  });
  const map = new Map<string, OpenCharge>();
  for (const row of rows) {
    if (!map.has(row.clinicId)) map.set(row.clinicId, row as OpenCharge);
  }
  return map;
}

/** Ultimo periodo con cobro (cualquier estado) de cada sede. */
export async function lastChargedPeriodFor(clinicIds: string[]): Promise<Map<string, string>> {
  if (!clinicIds.length) return new Map();
  const rows = await prisma.subscriptionCharge.groupBy({
    by: ["clinicId"],
    where: { clinicId: { in: clinicIds } },
    _max: { period: true },
  });
  return new Map(rows.filter((r) => r._max.period).map((r) => [r.clinicId, r._max.period as string]));
}

async function activeUsersFor(clinicIds: string[]): Promise<Map<string, number>> {
  if (!clinicIds.length) return new Map();
  const rows = await prisma.clinicMembership.groupBy({
    by: ["clinicId"],
    where: { clinicId: { in: clinicIds }, status: "ACTIVE", user: { status: "ACTIVE", isSuperAdmin: false } },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.clinicId, r._count._all]));
}

const listSelect = {
  id: true,
  name: true,
  city: true,
  taxId: true,
  isActive: true,
  billingStatus: true,
  planId: true,
  planName: true,
  monthlyPrice: true,
  trialEndsAt: true,
  subscriptionStartedAt: true,
  billingDay: true,
  aiTokenQuotaOverride: true,
  aiQuotaRule: true,
  aiPaused: true,
  plan: { select: { id: true, name: true, maxUsers: true, aiMonthlyTokenQuota: true } },
} as const;

/** Orden del listado: pago vencido primero, luego pruebas por vencer (las mas proximas), luego el resto por nombre. */
function sortRank(c: { isActive: boolean; billingStatus: string; trialEndsAt: Date | null }, now: Date): number {
  if (c.isActive && c.billingStatus === "PAST_DUE") return 0;
  if (c.isActive && c.billingStatus === "TRIAL") {
    const left = trialDaysLeft(c.trialEndsAt, now);
    if (left !== null && left <= 7) return 1;
  }
  return 2;
}

export async function searchClients(params: ClientSearchParams, now = new Date()): Promise<ClientListDto> {
  const textWhere = await searchWhere(params.q);
  const where: Prisma.ClinicWhereInput = { ...textWhere, ...statusFilterWhere(params.estado) };

  const [candidates, todos, activo, prueba, vencido, suspendido] = await Promise.all([
    // Solo lo necesario para ordenar; el detalle se carga para la pagina pedida.
    prisma.clinic.findMany({ where, select: { id: true, name: true, isActive: true, billingStatus: true, trialEndsAt: true } }),
    prisma.clinic.count({ where: textWhere }),
    prisma.clinic.count({ where: { ...textWhere, ...statusFilterWhere("activo") } }),
    prisma.clinic.count({ where: { ...textWhere, ...statusFilterWhere("prueba") } }),
    prisma.clinic.count({ where: { ...textWhere, ...statusFilterWhere("vencido") } }),
    prisma.clinic.count({ where: { ...textWhere, ...statusFilterWhere("suspendido") } }),
  ]);

  candidates.sort((a, b) => {
    const ra = sortRank(a, now);
    const rb = sortRank(b, now);
    if (ra !== rb) return ra - rb;
    if (ra === 1) return (a.trialEndsAt?.getTime() ?? 0) - (b.trialEndsAt?.getTime() ?? 0);
    return a.name.localeCompare(b.name, "es");
  });
  const pageIds = candidates.slice((params.page - 1) * params.pageSize, params.page * params.pageSize).map((c) => c.id);

  const items = await loadClientRows(pageIds, now);
  return {
    items,
    total: candidates.length,
    page: params.page,
    pageSize: params.pageSize,
    counts: { todos, activo, prueba, vencido, suspendido },
  };
}

/** Filas completas del listado para los ids dados, en el mismo orden. */
export async function loadClientRows(ids: string[], now = new Date()): Promise<ClientRowDto[]> {
  if (!ids.length) return [];
  const month = periodOf(now);
  const [clinics, open, lastCharged, users, usage, settings] = await Promise.all([
    prisma.clinic.findMany({ where: { id: { in: ids } }, select: listSelect }),
    openChargesFor(ids),
    lastChargedPeriodFor(ids),
    activeUsersFor(ids),
    usageByClinic(periodStart(month), periodStart(shiftPeriod(month, 1)), ids),
    getPlatformAiSettings(),
  ]);
  const byId = new Map(clinics.map((c) => [c.id, c]));
  return ids
    .map((id) => byId.get(id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c))
    .map((c) => {
      const monthlyPrice = num(c.monthlyPrice);
      const derived = deriveClientStatus(c, now);
      const nextCharge = buildNextCharge({ ...c, monthlyPrice }, open.get(c.id), now, lastCharged.get(c.id) ?? null);
      const used = usage.get(c.id)?.tokens ?? 0;
      const quota = buildAiQuotaDto(c, used, null, settings, month);
      const statusNote =
        derived.status === "PAGO_VENCIDO" && nextCharge?.daysOverdue
          ? `Vencido hace ${nextCharge.daysOverdue} ${nextCharge.daysOverdue === 1 ? "día" : "días"}`
          : derived.note;
      return {
        id: c.id,
        name: c.name,
        city: c.city,
        taxId: c.taxId,
        status: derived.status,
        statusLabel: derived.label,
        statusNote,
        plan: { id: c.planId, name: c.plan?.name ?? c.planName },
        monthlyPrice,
        users: { active: users.get(c.id) ?? 0, max: c.plan?.maxUsers ?? null },
        trialEndsAt: c.trialEndsAt?.toISOString() ?? null,
        nextCharge,
        ai: { usedTokens: used, quota: quota.quota, pct: quota.pct },
      };
    });
}

export async function getClientProfile(clinicId: string, now = new Date()): Promise<ClientProfileDto> {
  const clinic = await prisma.clinic.findUnique({
    where: { id: clinicId },
    select: {
      ...listSelect,
      phone: true,
      email: true,
      createdAt: true,
      canceledAt: true,
      billingMethod: true,
      suspendedAt: true,
      suspensionReason: true,
      suspensionNote: true,
      graceUntil: true,
    },
  });
  if (!clinic) throw new GestionError("Cliente no encontrado.", 404);

  const month = periodOf(now);
  const monthStart = periodStart(month);
  const monthEnd = periodStart(shiftPeriod(month, 1));
  const [open, lastCharged, users, usage, settings, lastPayment, overdueCount, patients, appointments, lastAccess] = await Promise.all([
    openChargesFor([clinicId]),
    lastChargedPeriodFor([clinicId]),
    activeUsersFor([clinicId]),
    usageByClinic(monthStart, monthEnd, [clinicId]),
    getPlatformAiSettings(),
    prisma.subscriptionPayment.findFirst({
      where: { clinicId },
      orderBy: { paidAt: "desc" },
      select: { paidAt: true, amount: true, method: true },
    }),
    prisma.subscriptionCharge.count({ where: { clinicId, status: "OVERDUE" } }),
    prisma.patient.count({ where: { clinicId } }),
    prisma.appointment.count({ where: { clinicId, startAt: { gte: monthStart, lt: monthEnd } } }),
    prisma.user.findFirst({
      where: { clinicMemberships: { some: { clinicId } }, isSuperAdmin: false, lastLoginAt: { not: null } },
      orderBy: { lastLoginAt: "desc" },
      select: { lastLoginAt: true },
    }),
  ]);

  const monthlyPrice = num(clinic.monthlyPrice);
  const derived = deriveClientStatus(clinic, now);
  const aiUsage = usage.get(clinicId) ?? { tokens: 0, cost: null };
  return {
    clinic: {
      id: clinic.id,
      name: clinic.name,
      city: clinic.city,
      taxId: clinic.taxId,
      phone: clinic.phone,
      email: clinic.email,
      isActive: clinic.isActive,
      billingStatus: clinic.billingStatus,
      status: derived.status,
      statusLabel: derived.label,
      createdAt: clinic.createdAt.toISOString(),
      trialEndsAt: clinic.trialEndsAt?.toISOString() ?? null,
      subscriptionStartedAt: clinic.subscriptionStartedAt?.toISOString() ?? null,
      canceledAt: clinic.canceledAt?.toISOString() ?? null,
      billingDay: clinic.billingDay,
      billingMethod: clinic.billingMethod,
      suspension: clinic.isActive
        ? null
        : clinic.suspendedAt
          ? { at: clinic.suspendedAt.toISOString(), reason: clinic.suspensionReason, note: clinic.suspensionNote }
          : null,
      graceUntil: clinic.graceUntil?.toISOString() ?? null,
    },
    subscription: {
      plan: { id: clinic.planId, name: clinic.plan?.name ?? clinic.planName },
      monthlyPrice,
      nextCharge: buildNextCharge({ ...clinic, monthlyPrice }, open.get(clinicId), now, lastCharged.get(clinicId) ?? null),
      lastPayment: lastPayment
        ? { paidAt: lastPayment.paidAt.toISOString(), amount: Number(lastPayment.amount), method: lastPayment.method as PaymentMethod }
        : null,
      upToDate: overdueCount === 0,
    },
    usage: {
      activeUsers: users.get(clinicId) ?? 0,
      maxUsers: clinic.plan?.maxUsers ?? null,
      patients,
      appointmentsThisMonth: appointments,
      lastAccessAt: lastAccess?.lastLoginAt?.toISOString() ?? null,
    },
    ai: buildAiQuotaDto(clinic, aiUsage.tokens, aiUsage.cost, settings, month),
  };
}

/**
 * Modulos de solo lectura (v1, decision D9): no hay un contrato de modulos por sede, asi que se derivan de los
 * permisos reales de los usuarios activos y de las opciones de la sede.
 */
export async function getClientModules(clinicId: string): Promise<ModuleRowDto[]> {
  const clinic = await prisma.clinic.findUnique({
    where: { id: clinicId },
    select: {
      id: true,
      settings: {
        select: { bookingEnabled: true, portalEnabled: true, clinicalAiEnabled: true, sharedSessionsEnabled: true },
      },
      memberships: {
        where: { status: "ACTIVE", user: { status: "ACTIVE" } },
        select: { user: { select: { role: true, permissions: true, isSuperAdmin: true } } },
      },
      _count: { select: { metaConnections: { where: { status: "CONNECTED" } } } },
    },
  });
  if (!clinic) throw new GestionError("Cliente no encontrado.", 404);

  const users = clinic.memberships.map((m) => m.user).filter((u) => !u.isSuperAdmin);
  const modules = permissionModuleRows(users);
  const s = clinic.settings;
  const flag = (key: string, label: string, on: boolean | undefined) =>
    modules.push({ key, label, state: on ? "ACTIVO" : "DESACTIVADO", source: "Configuración de la sede" });
  flag("RESERVA_ONLINE", "Reserva online", s?.bookingEnabled);
  flag("PORTAL_PACIENTE", "Portal del paciente", s?.portalEnabled);
  flag("IA_CLINICA", "IA en fichas clínicas", s?.clinicalAiEnabled);
  flag("SESIONES_COMPARTIDAS", "Equipos compartidos", s?.sharedSessionsEnabled);
  modules.push({
    key: "CANALES_META",
    label: "WhatsApp / Instagram / Messenger",
    state: clinic._count.metaConnections > 0 ? "ACTIVO" : "DESACTIVADO",
    source: clinic._count.metaConnections > 0 ? `${clinic._count.metaConnections} canal(es) conectado(s)` : "Sin canales conectados",
  });
  return modules;
}

/**
 * Actividad del cliente: registro de gestion (SuperAdminAuditLog) + historial legado (AuditLog SUPERADMIN_CLINIC*
 * escrito antes de este registro) + ultimos accesos de su equipo. Paginado por fecha (cursor ISO).
 */
export async function getClientActivity(
  clinicId: string,
  params: { cursor: string | null; limit: number }
): Promise<{ items: ActivityRowDto[]; nextCursor: string | null }> {
  const exists = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { id: true } });
  if (!exists) throw new GestionError("Cliente no encontrado.", 404);
  const before = params.cursor ? new Date(params.cursor) : null;
  if (before && Number.isNaN(before.getTime())) throw new GestionError("Cursor invalido.", 400);
  const take = params.limit + 1;

  const [gestion, legacy, access] = await Promise.all([
    prisma.superAdminAuditLog.findMany({
      where: { clinicId, ...(before ? { createdAt: { lt: before } } : {}) },
      orderBy: { createdAt: "desc" },
      take,
      select: { id: true, createdAt: true, actorEmail: true, action: true, summary: true, note: true },
    }),
    // Las filas legadas que escribe el helper nuevo traen "summary" en el detalle: se omiten para no duplicar.
    prisma.auditLog.findMany({
      where: {
        event: { startsWith: "SUPERADMIN_CLINIC" },
        detail: { contains: clinicId },
        NOT: { detail: { contains: '"summary":' } },
        ...(before ? { occurredAt: { lt: before } } : {}),
      },
      orderBy: { occurredAt: "desc" },
      take,
      select: { id: true, occurredAt: true, author: true, event: true },
    }),
    prisma.user.findMany({
      where: {
        clinicMemberships: { some: { clinicId } },
        isSuperAdmin: false,
        lastLoginAt: before ? { not: null, lt: before } : { not: null },
      },
      orderBy: { lastLoginAt: "desc" },
      take,
      select: { id: true, email: true, lastLoginAt: true },
    }),
  ]);

  const rows: ActivityRowDto[] = [
    ...gestion.map((g) => ({
      id: `g_${g.id}`,
      at: g.createdAt.toISOString(),
      actor: g.actorEmail,
      action: g.action,
      summary: g.summary,
      note: g.note,
      source: "gestion" as const,
    })),
    ...legacy.map((l) => ({
      id: `a_${l.id}`,
      at: l.occurredAt.toISOString(),
      actor: l.author,
      action: l.event.replace(/^SUPERADMIN_/, ""),
      summary: LEGACY_LABELS[l.event] ?? l.event,
      note: null,
      source: "auditoria" as const,
    })),
    ...access.map((u) => ({
      id: `u_${u.id}_${u.lastLoginAt?.getTime()}`,
      at: (u.lastLoginAt as Date).toISOString(),
      actor: u.email,
      action: "LOGIN",
      summary: `Último inicio de sesión de ${u.email}.`,
      note: null,
      source: "acceso" as const,
    })),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));

  const items = rows.slice(0, params.limit);
  const nextCursor = rows.length > params.limit ? items[items.length - 1]?.at ?? null : null;
  return { items, nextCursor };
}

const LEGACY_LABELS: Record<string, string> = {
  SUPERADMIN_CLINIC_CREATE: "Sede creada.",
  SUPERADMIN_CLINIC_UPDATE: "Datos de la sede editados.",
  SUPERADMIN_CLINIC_SUSPEND: "Sede suspendida.",
  SUPERADMIN_CLINIC_REACTIVATE: "Sede reactivada.",
  SUPERADMIN_CLINIC_PAST_DUE: "Sede marcada con pago vencido.",
  SUPERADMIN_CLINIC_PAID: "Sede marcada al día.",
  SUPERADMIN_CLINIC_CANCEL: "Sede cancelada.",
  SUPERADMIN_CLINIC_EXTEND_TRIAL: "Prueba extendida.",
  SUPERADMIN_CLINIC_END_TRIAL_CONVERT: "Prueba convertida en suscripción.",
  SUPERADMIN_CLINIC_END_TRIAL_CANCEL: "Prueba terminada sin convertir.",
};
