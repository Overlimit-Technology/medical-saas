/**
 * GC03 · Remuneraciones: la liquidación de cada profesional del mes con sus comisiones (reglas por prestación y por
 * convenio), bonos, descuentos y anticipos, y el flujo revisar → ajustar → aprobar → pagar. Aprobar congela los montos
 * en la boleta del profesional (GC09); pagar es marcar esa boleta pagada una vez emitida. Cada cambio queda en el
 * historial. Administración o quien tiene el permiso LIQUIDACIONES; todo filtra por sede.
 */
import { prisma } from "@/lib/prisma";
import { professionalName } from "@/lib/people/professionalName";
import { addDaysToDateString, chileStartOfDay } from "@/lib/chileTime";
import {
  ADJUSTMENT_KIND_LABEL,
  adjustmentProblem,
  computeLiquidation,
  type AdjustmentKind,
  type AdjustmentMode,
  type Liquidation,
} from "@/lib/professional-payouts/liquidation";
import { AuditService } from "@/server/audit/AuditService";
import { ProfessionalPayoutsService } from "@/server/professional-payouts/ProfessionalPayoutsService";

export type PayrollSession = { userId: string; clinicId: string; role: string; permissions: readonly string[]; isSuperAdmin?: boolean };

export class PayrollError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
    this.name = "PayrollError";
  }
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export function canManagePayroll(s: PayrollSession) {
  return s.role === "ADMIN" || s.isSuperAdmin === true || s.permissions.includes("LIQUIDACIONES");
}
function requireManage(s: PayrollSession) {
  if (!canManagePayroll(s)) throw new PayrollError("Solo Administración ve las liquidaciones.", 403);
}
function requireMonth(month: string) {
  if (!MONTH.test(month)) throw new PayrollError("Mes inválido. Usa el formato AAAA-MM.");
}

async function audit(s: PayrollSession, action: string, summary: string, entityId?: string) {
  await AuditService.record({ clinicId: s.clinicId, actorId: s.userId, module: "caja", action, summary, entityType: "payroll", entityId: entityId ?? null });
}

const num = (v: { toString(): string } | number | null | undefined) => (v === null || v === undefined ? 0 : Math.round(Number(v.toString())));
const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;

/** Límites del mes en días de Chile. */
function monthBounds(month: string) {
  const first = `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return { gte: chileStartOfDay(first), lt: chileStartOfDay(next), last: addDaysToDateString(next, -1) };
}

export type PayrollAdjustmentView = {
  id: string;
  kind: AdjustmentKind;
  mode: AdjustmentMode;
  value: number;
  amount: number;
  reason: string;
  createdAt: string;
};

/** Lo que atendió en el mes, por tratamiento. */
export type PayrollItem = { name: string; sessionCount: number; grossAmount: number };

export type PayrollRow = {
  doctorId: string;
  name: string;
  specialty: string;
  /** Ya no está en el equipo, pero hay algo suyo que pagar en el mes. */
  former: boolean;
  sessionCount: number;
  items: PayrollItem[];
  liquidation: Liquidation;
  adjustments: PayrollAdjustmentView[];
  /** Boleta del mes (GC09) si existe. */
  invoice: { id: string; status: string; invoiceNumber: string | null; approvedAt: string | null; paidAt: string | null } | null;
  /** Aprobada: lo que se muestra son los montos congelados. */
  approved: boolean;
  /** Montos congelados al aprobar (null si no está aprobada). */
  frozen: Liquidation | null;
};

/** Comisiones y lo cobrado en la caja por profesional en el mes (cobros no anulados ni devueltos por completo). */
async function cajaByDoctor(clinicId: string, month: string) {
  const { gte, lt } = monthBounds(month);
  const items = await prisma.saleItem.findMany({
    where: { doctorId: { not: null }, sale: { clinicId, status: { notIn: ["VOIDED", "REFUNDED"] }, createdAt: { gte, lt } } },
    select: { doctorId: true, description: true, total: true, quantity: true, commissionAmount: true },
  });
  const out = new Map<string, { gross: number; commission: number; units: number; items: Map<string, PayrollItem> }>();
  for (const i of items) {
    const row = out.get(i.doctorId!) ?? { gross: 0, commission: 0, units: 0, items: new Map<string, PayrollItem>() };
    const item = row.items.get(i.description) ?? { name: i.description, sessionCount: 0, grossAmount: 0 };
    item.sessionCount += i.quantity;
    item.grossAmount += i.total;
    row.items.set(i.description, item);
    row.gross += i.total;
    row.commission += i.commissionAmount;
    row.units += i.quantity;
    out.set(i.doctorId!, row);
  }
  return out;
}

function frozenOf(inv: {
  payMode: string;
  grossAmount: unknown;
  clinicRetentionAmount: unknown;
  commissionAmount: unknown;
  bonusAmount: unknown;
  deductionAmount: unknown;
  baseAmount: unknown;
  siiRetentionAmount: unknown;
  netAmount: unknown;
  advanceAmount: unknown;
  payableAmount: unknown;
}): Liquidation {
  const n = (v: unknown) => num(v as number | null);
  return {
    payMode: inv.payMode === "COMMISSION" ? "COMMISSION" : "SPLIT",
    grossAmount: n(inv.grossAmount),
    clinicRetentionAmount: n(inv.clinicRetentionAmount),
    commissionAmount: n(inv.commissionAmount),
    bonusAmount: n(inv.bonusAmount),
    deductionAmount: n(inv.deductionAmount),
    invoiceAmount: n(inv.baseAmount),
    siiRetentionAmount: n(inv.siiRetentionAmount),
    liquidAmount: n(inv.netAmount),
    advanceAmount: n(inv.advanceAmount),
    payableAmount: inv.payableAmount === null ? n(inv.netAmount) - n(inv.advanceAmount) : n(inv.payableAmount),
    lines: [],
  };
}

/** Revisar: la liquidación de todos los profesionales del mes. */
export async function getPayroll(s: PayrollSession, month: string) {
  requireManage(s);
  requireMonth(month);
  return payrollOf(s.clinicId, month);
}

export type MyPayroll = {
  status: "OPEN" | "APPROVED" | "PAID";
  sessionCount: number;
  liquidation: Liquidation;
  /** Vacío si ya no suma lo aprobado, porque hubo cobros después. */
  items: PayrollItem[];
};

/** Lo de uno mismo en el mes, con la misma cuenta que ve administración. Los motivos de cada ajuste van en la liquidación aprobada. */
export async function myPayroll(s: Pick<PayrollSession, "userId" | "clinicId">, month: string): Promise<MyPayroll | null> {
  requireMonth(month);
  const row = (await payrollOf(s.clinicId, month)).rows.find((r) => r.doctorId === s.userId);
  if (!row) return null;
  const liquidation = row.frozen ?? row.liquidation;
  return {
    status: row.invoice?.status === "PAID" ? "PAID" : row.approved ? "APPROVED" : "OPEN",
    sessionCount: row.sessionCount,
    liquidation,
    items: row.items.reduce((a, i) => a + i.grossAmount, 0) === liquidation.grossAmount ? row.items : [],
  };
}

async function payrollOf(clinicId: string, month: string) {
  const [{ settings, professionals }, caja, rules, adjustments, invoices] = await Promise.all([
    ProfessionalPayoutsService.getMonthlyPayoutRows(clinicId, month),
    cajaByDoctor(clinicId, month),
    prisma.commissionRule.findMany({ where: { clinicId }, select: { doctorId: true } }),
    prisma.payoutAdjustment.findMany({ where: { clinicId, month, voidedAt: null }, orderBy: { createdAt: "asc" } }),
    prisma.professionalInvoice.findMany({ where: { clinicId, month } }),
  ]);
  const withRules = new Set(rules.map((r) => r.doctorId));
  const rows: PayrollRow[] = professionals.map((p) => {
    const commissionMode = withRules.has(p.doctorId);
    const c = caja.get(p.doctorId);
    const adj = adjustments.filter((a) => a.doctorId === p.doctorId);
    const liquidation = computeLiquidation({
      grossAmount: commissionMode ? (c?.gross ?? 0) : p.grossAmount,
      commissionAmount: commissionMode ? (c?.commission ?? 0) : null,
      clinicPercentage: settings.clinicPercentage,
      siiPercentage: settings.siiPercentage,
      adjustments: adj.map((a) => ({ id: a.id, kind: a.kind as AdjustmentKind, mode: a.mode as AdjustmentMode, value: a.value })),
    });
    const inv = invoices.find((i) => i.doctorId === p.doctorId) ?? null;
    const approved = Boolean(inv?.approvedAt);
    return {
      doctorId: p.doctorId,
      name: p.name,
      specialty: p.specialty,
      former: Boolean(p.former),
      sessionCount: approved && inv ? inv.sessionCount : commissionMode ? (c?.units ?? 0) : p.sessionCount,
      items: commissionMode ? Array.from(c?.items.values() ?? []) : p.treatments.map(({ name, sessionCount, grossAmount }) => ({ name, sessionCount, grossAmount })),
      liquidation,
      adjustments: adj.map((a) => ({
        id: a.id,
        kind: a.kind as AdjustmentKind,
        mode: a.mode as AdjustmentMode,
        value: a.value,
        amount: liquidation.lines.find((l) => l.id === a.id)?.amount ?? 0,
        reason: a.reason,
        createdAt: a.createdAt.toISOString(),
      })),
      invoice: inv
        ? {
            id: inv.id,
            status: inv.status,
            invoiceNumber: inv.invoiceNumber,
            approvedAt: inv.approvedAt?.toISOString() ?? null,
            paidAt: inv.paidAt?.toISOString() ?? null,
          }
        : null,
      approved,
      frozen: approved && inv ? frozenOf(inv) : null,
    };
  });
  const shown = (r: PayrollRow) => r.frozen ?? r.liquidation;
  const sum = (k: keyof Omit<Liquidation, "payMode" | "lines">) => rows.reduce((a, r) => a + (shown(r)[k] as number), 0);
  return {
    month,
    settings,
    rows,
    totals: {
      professionals: rows.filter((r) => shown(r).invoiceAmount > 0 || r.adjustments.length > 0).length,
      gross: sum("grossAmount"),
      invoice: sum("invoiceAmount"),
      sii: sum("siiRetentionAmount"),
      advances: sum("advanceAmount"),
      payable: sum("payableAmount"),
      approved: rows.filter((r) => r.approved).length,
    },
  };
}

async function invoiceOf(s: PayrollSession, doctorId: string, month: string) {
  return prisma.professionalInvoice.findUnique({ where: { clinicId_doctorId_month: { clinicId: s.clinicId, doctorId, month } } });
}

async function requireDoctor(s: PayrollSession, doctorId: string) {
  const member = await prisma.clinicMembership.findFirst({ where: { clinicId: s.clinicId, userId: doctorId }, select: { id: true } });
  if (!member) throw new PayrollError("Profesional no encontrado en esta sede.", 404);
}

async function requireOpen(s: PayrollSession, doctorId: string, month: string) {
  const inv = await invoiceOf(s, doctorId, month);
  if (inv?.approvedAt) throw new PayrollError("La liquidación ya está aprobada: reábrela para ajustarla.", 409);
}

/** Ajustar: bono, descuento o anticipo del mes. */
export async function addAdjustment(
  s: PayrollSession,
  input: { doctorId: string; month: string; kind: AdjustmentKind; mode: AdjustmentMode; value: number; reason: string },
) {
  requireManage(s);
  requireMonth(input.month);
  const problem = adjustmentProblem(input);
  if (problem) throw new PayrollError(problem);
  const reason = input.reason?.trim().slice(0, 200);
  if (!reason) throw new PayrollError("Escribe el motivo del ajuste.");
  await requireDoctor(s, input.doctorId);
  await requireOpen(s, input.doctorId, input.month);
  const row = await prisma.payoutAdjustment.create({
    data: {
      clinicId: s.clinicId,
      doctorId: input.doctorId,
      month: input.month,
      kind: input.kind,
      mode: input.mode,
      value: input.value,
      reason,
      createdById: s.userId,
    },
  });
  const what = input.mode === "PERCENT" ? `${input.value / 100} %` : pesos(input.value);
  await audit(s, "payroll_adjustment_added", `${ADJUSTMENT_KIND_LABEL[input.kind]} de ${what} en la liquidación de ${input.month}: ${reason}`, row.id);
  return row;
}

/** Anula un ajuste (no se borra). */
export async function voidAdjustment(s: PayrollSession, id: string) {
  requireManage(s);
  const row = await prisma.payoutAdjustment.findFirst({ where: { id, clinicId: s.clinicId } });
  if (!row) throw new PayrollError("Ajuste no encontrado.", 404);
  if (row.voidedAt) throw new PayrollError("El ajuste ya está anulado.", 409);
  await requireOpen(s, row.doctorId, row.month);
  await prisma.payoutAdjustment.update({ where: { id }, data: { voidedAt: new Date(), voidedById: s.userId } });
  const what = row.mode === "PERCENT" ? `${row.value / 100} %` : pesos(row.value);
  await audit(
    s,
    "payroll_adjustment_voided",
    `Anuló ${ADJUSTMENT_KIND_LABEL[row.kind as AdjustmentKind].toLowerCase()} de ${what} (${row.month}): ${row.reason}`,
    id,
  );
}

/**
 * Aprobar: congela los montos en la boleta del mes (la crea si no existe). Una boleta ya emitida, pagada o anulada no se
 * toca. Devuelve la liquidación aprobada.
 */
export async function approve(s: PayrollSession, month: string, doctorId: string) {
  requireManage(s);
  requireMonth(month);
  const payroll = await getPayroll(s, month);
  const row = payroll.rows.find((r) => r.doctorId === doctorId);
  if (!row) throw new PayrollError("Profesional no encontrado en esta sede.", 404);
  if (row.approved) throw new PayrollError("La liquidación ya está aprobada.", 409);
  const inv = await invoiceOf(s, doctorId, month);
  if (inv && inv.status !== "PENDING") throw new PayrollError("La boleta de este mes ya está emitida o cerrada: no se puede volver a aprobar.", 409);
  const l = row.liquidation;
  if (l.invoiceAmount <= 0 && l.advanceAmount <= 0) throw new PayrollError("No hay nada que liquidar para este profesional en el mes.");
  const data = {
    sessionCount: row.sessionCount,
    grossAmount: l.grossAmount,
    clinicPercentage: payroll.settings.clinicPercentage,
    clinicRetentionAmount: l.clinicRetentionAmount,
    baseAmount: l.invoiceAmount,
    siiPercentage: payroll.settings.siiPercentage,
    siiRetentionAmount: l.siiRetentionAmount,
    netAmount: l.liquidAmount,
    payMode: l.payMode,
    commissionAmount: l.commissionAmount,
    bonusAmount: l.bonusAmount,
    deductionAmount: l.deductionAmount,
    advanceAmount: l.advanceAmount,
    payableAmount: l.payableAmount,
    approvedAt: new Date(),
    approvedById: s.userId,
  };
  const saved = inv
    ? await prisma.professionalInvoice.update({ where: { id: inv.id }, data })
    : await prisma.professionalInvoice.create({ data: { ...data, clinicId: s.clinicId, doctorId, month } });
  await audit(
    s,
    "payroll_approved",
    `Aprobó la liquidación de ${row.name} (${month}): boleta ${pesos(l.invoiceAmount)}, a pagar ${pesos(l.payableAmount)}`,
    saved.id,
  );
  return {
    ...row,
    approved: true,
    frozen: l,
    invoice: { id: saved.id, status: saved.status, invoiceNumber: saved.invoiceNumber, approvedAt: saved.approvedAt!.toISOString(), paidAt: null },
  };
}

/** Reabrir una liquidación aprobada para ajustarla (solo si la boleta no se emitió). */
export async function reopen(s: PayrollSession, month: string, doctorId: string) {
  requireManage(s);
  requireMonth(month);
  const inv = await invoiceOf(s, doctorId, month);
  if (!inv?.approvedAt) throw new PayrollError("La liquidación no está aprobada.", 409);
  if (inv.status !== "PENDING") throw new PayrollError("La boleta ya está emitida o cerrada: no se puede reabrir.", 409);
  await prisma.professionalInvoice.update({ where: { id: inv.id }, data: { approvedAt: null, approvedById: null } });
  await audit(s, "payroll_reopened", `Reabrió la liquidación de ${month} para ajustarla`, inv.id);
}

/** Aprueba todas las del mes que tengan algo que liquidar y sigan abiertas (al cerrar el mes y avisar). */
export async function approveMonth(s: PayrollSession, month: string) {
  const payroll = await getPayroll(s, month);
  const done: string[] = [];
  for (const r of payroll.rows) {
    if (r.approved || (r.invoice && r.invoice.status !== "PENDING")) continue;
    if (r.liquidation.invoiceAmount <= 0 && r.liquidation.advanceAmount <= 0) continue;
    await approve(s, month, r.doctorId);
    done.push(r.doctorId);
  }
  return done;
}

// ---------------------------------------------------------------------------
// Liquidación para imprimir (PDF)
// ---------------------------------------------------------------------------

export async function liquidationDocument(s: PayrollSession, invoiceId: string) {
  const inv = await prisma.professionalInvoice.findFirst({
    where: { id: invoiceId, clinicId: s.clinicId },
    include: {
      doctor: { select: { email: true, profile: { select: { firstName: true, lastName: true, rut: true } } } },
      clinic: { select: { name: true, legalName: true, taxId: true } },
    },
  });
  if (!inv) throw new PayrollError("Liquidación no encontrada.", 404);
  // El profesional ve la suya; Administración, todas.
  if (inv.doctorId !== s.userId) requireManage(s);
  if (!inv.approvedAt) throw new PayrollError("La liquidación todavía no está aprobada.", 409);
  const adjustments = await prisma.payoutAdjustment.findMany({
    where: { clinicId: s.clinicId, doctorId: inv.doctorId, month: inv.month, voidedAt: null, createdAt: { lte: inv.approvedAt } },
    orderBy: { createdAt: "asc" },
  });
  const l = frozenOf(inv);
  const name = professionalName(inv.doctor);
  return {
    id: inv.id,
    month: inv.month,
    clinic: { name: inv.clinic.legalName?.trim() || inv.clinic.name, taxId: inv.clinic.taxId },
    doctor: { name, rut: inv.doctor.profile?.rut ?? null },
    sessionCount: inv.sessionCount,
    clinicPercentage: Number(inv.clinicPercentage),
    siiPercentage: Number(inv.siiPercentage),
    liquidation: l,
    adjustments: adjustments.map((a) => ({
      kind: a.kind as AdjustmentKind,
      mode: a.mode as AdjustmentMode,
      value: a.value,
      amount: a.mode === "PERCENT" ? Math.round((l.commissionAmount * a.value) / 10_000) : a.value,
      reason: a.reason,
    })),
    invoice: { status: inv.status, number: inv.invoiceNumber, issuedAt: inv.issuedAt?.toISOString() ?? null, paidAt: inv.paidAt?.toISOString() ?? null },
    approvedAt: inv.approvedAt.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Reglas de comisión
// ---------------------------------------------------------------------------

export async function listCommissionRules(s: PayrollSession) {
  requireManage(s);
  const [rules, treatments, agreements, doctors] = await Promise.all([
    prisma.commissionRule.findMany({ where: { clinicId: s.clinicId }, orderBy: [{ doctorId: "asc" }] }),
    prisma.treatment.findMany({ where: { clinicId: s.clinicId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.agreement.findMany({ where: { clinicId: s.clinicId }, select: { id: true, name: true, active: true }, orderBy: { name: "asc" } }),
    prisma.user.findMany({
      where: { role: "DOCTOR", status: "ACTIVE", clinicMemberships: { some: { clinicId: s.clinicId, status: "ACTIVE" } } },
      select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } },
    }),
  ]);
  return {
    rules,
    treatments,
    agreements,
    doctors: doctors
      .map((d) => ({ id: d.id, name: `${d.profile?.firstName ?? ""} ${d.profile?.lastName ?? ""}`.trim() || d.email }))
      .sort((a, b) => a.name.localeCompare(b.name, "es")),
  };
}

export type CommissionRuleInput = { doctorId: string; treatmentId?: string | null; agreementId?: string | null; kind: "PERCENT" | "AMOUNT"; value: number };

export async function saveCommissionRule(s: PayrollSession, input: CommissionRuleInput, id?: string) {
  requireManage(s);
  if (input.kind !== "PERCENT" && input.kind !== "AMOUNT") throw new PayrollError("Tipo de comisión no válido.");
  if (!Number.isInteger(input.value) || input.value <= 0) throw new PayrollError("La comisión debe ser mayor que cero.");
  if (input.kind === "PERCENT" && input.value > 100) throw new PayrollError("El porcentaje no puede pasar de 100 %.");
  await requireDoctor(s, input.doctorId);
  const [treatment, agreement] = await Promise.all([
    input.treatmentId ? prisma.treatment.findFirst({ where: { id: input.treatmentId, clinicId: s.clinicId }, select: { name: true } }) : null,
    input.agreementId ? prisma.agreement.findFirst({ where: { id: input.agreementId, clinicId: s.clinicId }, select: { name: true } }) : null,
  ]);
  if (input.treatmentId && !treatment) throw new PayrollError("Prestación no encontrada.", 404);
  if (input.agreementId && !agreement) throw new PayrollError("Convenio no encontrado.", 404);
  const key = { clinicId: s.clinicId, doctorId: input.doctorId, treatmentId: input.treatmentId || null, agreementId: input.agreementId || null };
  const dup = await prisma.commissionRule.findFirst({ where: { ...key, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
  if (dup) throw new PayrollError("Ya hay una regla para ese profesional, prestación y convenio: edítala.", 409);
  const data = { ...key, kind: input.kind, value: input.value };
  let rule;
  if (id) {
    const current = await prisma.commissionRule.findFirst({ where: { id, clinicId: s.clinicId } });
    if (!current) throw new PayrollError("Regla no encontrada.", 404);
    rule = await prisma.commissionRule.update({ where: { id }, data });
  } else {
    rule = await prisma.commissionRule.create({ data });
  }
  const scope = [treatment?.name ?? "todas las prestaciones", agreement ? `con ${agreement.name}` : null].filter(Boolean).join(" ");
  await audit(s, "commission_rule_saved", `Regla de comisión ${input.kind === "PERCENT" ? `${input.value} %` : pesos(input.value)} para ${scope}`, rule.id);
  return rule;
}

export async function deleteCommissionRule(s: PayrollSession, id: string) {
  requireManage(s);
  const rule = await prisma.commissionRule.findFirst({ where: { id, clinicId: s.clinicId } });
  if (!rule) throw new PayrollError("Regla no encontrada.", 404);
  await prisma.commissionRule.delete({ where: { id } });
  await audit(s, "commission_rule_deleted", `Quitó una regla de comisión (${rule.kind === "PERCENT" ? `${rule.value} %` : pesos(rule.value)})`, id);
}
