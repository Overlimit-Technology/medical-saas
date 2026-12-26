/**
 * GC05 · Convenios. Entidades y tarifas (Administración), convenios del paciente (recepción o quien edita
 * pacientes), lo que la caja necesita para cobrar y las cuentas por cobrar a cada entidad (reportes).
 * Todo filtra por sede. Las ventas guardan una copia de lo calculado: cambiar una tarifa no toca lo vendido.
 */
import { prisma } from "@/lib/prisma";
import { canPerform } from "@/lib/permissions";
import { canUseCaja } from "@/lib/navigation";
import { addDaysToDateString, chileDateString, readableDay } from "@/lib/chileTime";
import {
  AGREEMENT_KINDS,
  findOverlap,
  tariffProblem,
  type AgreementKind,
  type CoverageKind,
  type ReceivableStatus,
  type TariffLike,
} from "@/lib/agreements/coverage";
import { AuditService } from "@/server/audit/AuditService";
import { requireFeature } from "@/server/plans/EntitlementsService";

export type AgreementSession = { userId: string; clinicId: string; role: string; permissions: readonly string[]; actions?: unknown; isSuperAdmin?: boolean };

export class AgreementError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
    this.name = "AgreementError";
  }
}

const isAdmin = (s: AgreementSession) => s.role === "ADMIN" || s.isSuperAdmin === true;
const clean = (v: string | null | undefined, max: number) => (v?.trim() ? v.trim().slice(0, max) : null);

function requireAdmin(s: AgreementSession) {
  if (!isAdmin(s)) throw new AgreementError("Solo Administración configura los convenios.", 403);
}
function requirePatientAccess(s: AgreementSession, need: "view" | "edit") {
  if (!canPerform(s, "PATIENTS", need) && !canUseCaja(s)) throw new AgreementError("Acceso denegado.", 403);
}
export function canSeeReceivables(s: AgreementSession) {
  return isAdmin(s) || s.permissions.includes("REPORTES");
}

async function audit(s: AgreementSession, action: string, summary: string, entityId?: string, module: "configuracion" | "caja" = "configuracion") {
  await AuditService.record({ clinicId: s.clinicId, actorId: s.userId, module, action, summary, entityType: "agreement", entityId: entityId ?? null });
}

// ---------------------------------------------------------------------------
// Entidades y tarifas
// ---------------------------------------------------------------------------

export type AgreementInput = {
  name: string;
  kind: AgreementKind;
  taxId?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  paymentTermDays?: number | null;
  notes?: string | null;
  active?: boolean;
};

export async function listAgreements(s: AgreementSession, opts: { includeInactive?: boolean } = {}) {
  requireAdmin(s);
  const rows = await prisma.agreement.findMany({
    where: { clinicId: s.clinicId, ...(opts.includeInactive ? {} : { active: true }) },
    orderBy: [{ active: "desc" }, { name: "asc" }],
    include: {
      tariffs: { where: { active: true }, orderBy: [{ treatmentId: "asc" }, { validFrom: "desc" }] },
      _count: { select: { patients: { where: { active: true } } } },
    },
  });
  const pending = await prisma.agreementReceivable.groupBy({
    by: ["agreementId"],
    where: { clinicId: s.clinicId, status: { in: ["PENDING", "INVOICED"] } },
    _sum: { amount: true },
  });
  const owed = new Map(pending.map((p) => [p.agreementId, p._sum.amount ?? 0]));
  const treatmentIds = Array.from(new Set(rows.flatMap((r) => r.tariffs.map((t) => t.treatmentId)).filter((x): x is string => Boolean(x))));
  const treatments = treatmentIds.length
    ? await prisma.treatment.findMany({ where: { id: { in: treatmentIds }, clinicId: s.clinicId }, select: { id: true, name: true, price: true } })
    : [];
  const tById = new Map(treatments.map((t) => [t.id, t]));
  return rows.map(({ _count, tariffs, ...a }) => ({
    ...a,
    patients: _count.patients,
    owed: owed.get(a.id) ?? 0,
    tariffs: tariffs.map((t) => ({
      ...t,
      treatmentName: t.treatmentId ? (tById.get(t.treatmentId)?.name ?? "Prestación eliminada") : null,
      listPrice: t.treatmentId ? Math.round(Number(tById.get(t.treatmentId)?.price ?? 0)) : null,
    })),
  }));
}

function agreementData(input: AgreementInput) {
  const name = clean(input.name, 80);
  if (!name) throw new AgreementError("Escribe el nombre del convenio.");
  if (!AGREEMENT_KINDS.includes(input.kind)) throw new AgreementError("Elige el tipo de convenio.");
  const term = input.paymentTermDays ?? 30;
  if (!Number.isInteger(term) || term < 0 || term > 365) throw new AgreementError("El plazo de pago debe ser de 0 a 365 días.");
  return {
    name,
    kind: input.kind,
    taxId: clean(input.taxId, 20),
    contactName: clean(input.contactName, 80),
    contactEmail: clean(input.contactEmail, 120),
    contactPhone: clean(input.contactPhone, 30),
    paymentTermDays: term,
    notes: clean(input.notes, 500),
  };
}

export async function createAgreement(s: AgreementSession, input: AgreementInput) {
  requireAdmin(s);
  await requireFeature(s.clinicId, "agreements");
  const data = agreementData(input);
  if (await prisma.agreement.findFirst({ where: { clinicId: s.clinicId, name: data.name }, select: { id: true } }))
    throw new AgreementError("Ya hay un convenio con ese nombre.", 409);
  const row = await prisma.agreement.create({ data: { ...data, clinicId: s.clinicId, createdById: s.userId } });
  await audit(s, "agreement_created", `Creó el convenio «${row.name}»`, row.id);
  return row;
}

export async function updateAgreement(s: AgreementSession, id: string, input: AgreementInput) {
  requireAdmin(s);
  const current = await prisma.agreement.findFirst({ where: { id, clinicId: s.clinicId } });
  if (!current) throw new AgreementError("Convenio no encontrado.", 404);
  const data = agreementData(input);
  if (
    data.name !== current.name &&
    (await prisma.agreement.findFirst({ where: { clinicId: s.clinicId, name: data.name, id: { not: id } }, select: { id: true } }))
  )
    throw new AgreementError("Ya hay un convenio con ese nombre.", 409);
  const row = await prisma.agreement.update({ where: { id }, data: { ...data, active: input.active ?? current.active } });
  const what = input.active === false && current.active ? "Desactivó" : input.active === true && !current.active ? "Reactivó" : "Editó";
  await audit(s, "agreement_updated", `${what} el convenio «${row.name}»`, row.id);
  return row;
}

export type TariffInput = {
  treatmentId?: string | null;
  price?: number | null;
  coverageKind: CoverageKind;
  coverageValue: number;
  copay?: number | null;
  validFrom: string;
  validTo?: string | null;
};

async function tariffData(s: AgreementSession, agreementId: string, input: TariffInput, id?: string) {
  const agreement = await prisma.agreement.findFirst({ where: { id: agreementId, clinicId: s.clinicId }, include: { tariffs: true } });
  if (!agreement) throw new AgreementError("Convenio no encontrado.", 404);
  const treatmentId = input.treatmentId || null;
  if (treatmentId && !(await prisma.treatment.findFirst({ where: { id: treatmentId, clinicId: s.clinicId }, select: { id: true } })))
    throw new AgreementError("La prestación no existe en esta sede.", 404);
  const t = {
    treatmentId,
    price: input.price ?? null,
    coverageKind: input.coverageKind,
    coverageValue: input.coverageValue ?? 0,
    copay: input.copay ?? null,
    validFrom: input.validFrom,
    validTo: input.validTo || null,
  };
  const problem = tariffProblem(t);
  if (problem) throw new AgreementError(problem);
  const clash = findOverlap(agreement.tariffs as unknown as TariffLike[], { ...t, id: id ?? null });
  if (clash)
    throw new AgreementError(
      `Se cruza con otra tarifa de la misma prestación (desde ${readableDay(clash.validFrom)}${clash.validTo ? ` hasta ${readableDay(clash.validTo)}` : ", sin término"}). Cierra esa vigencia primero.`,
      409,
    );
  return { agreement, data: t };
}

export async function addTariff(s: AgreementSession, agreementId: string, input: TariffInput) {
  requireAdmin(s);
  const { agreement, data } = await tariffData(s, agreementId, input);
  const row = await prisma.agreementTariff.create({ data: { ...data, clinicId: s.clinicId, agreementId, createdById: s.userId } });
  await audit(s, "agreement_tariff_created", `Agregó una tarifa al convenio «${agreement.name}»`, agreementId);
  return row;
}

export async function updateTariff(s: AgreementSession, agreementId: string, tariffId: string, input: TariffInput) {
  requireAdmin(s);
  const current = await prisma.agreementTariff.findFirst({ where: { id: tariffId, agreementId, clinicId: s.clinicId, active: true } });
  if (!current) throw new AgreementError("Tarifa no encontrada.", 404);
  const { agreement, data } = await tariffData(s, agreementId, input, tariffId);
  const row = await prisma.agreementTariff.update({ where: { id: tariffId }, data });
  await audit(s, "agreement_tariff_updated", `Editó una tarifa del convenio «${agreement.name}» (las ventas pasadas no cambian)`, agreementId);
  return row;
}

export async function removeTariff(s: AgreementSession, agreementId: string, tariffId: string) {
  requireAdmin(s);
  const current = await prisma.agreementTariff.findFirst({
    where: { id: tariffId, agreementId, clinicId: s.clinicId, active: true },
    include: { agreement: { select: { name: true } } },
  });
  if (!current) throw new AgreementError("Tarifa no encontrada.", 404);
  await prisma.agreementTariff.update({ where: { id: tariffId }, data: { active: false } });
  await audit(s, "agreement_tariff_removed", `Quitó una tarifa del convenio «${current.agreement.name}»`, agreementId);
}

// ---------------------------------------------------------------------------
// Convenios del paciente
// ---------------------------------------------------------------------------

async function patientInClinic(s: AgreementSession, patientId: string) {
  const p = await prisma.patient.findFirst({ where: { id: patientId, clinicId: s.clinicId }, select: { id: true } });
  if (!p) throw new AgreementError("Paciente no encontrado.", 404);
}

export async function listPatientAgreements(s: AgreementSession, patientId: string) {
  requirePatientAccess(s, "view");
  await patientInClinic(s, patientId);
  const [rows, options] = await Promise.all([
    prisma.patientAgreement.findMany({
      where: { clinicId: s.clinicId, patientId, active: true },
      include: { agreement: { select: { id: true, name: true, kind: true, active: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.agreement.findMany({ where: { clinicId: s.clinicId, active: true }, select: { id: true, name: true, kind: true }, orderBy: { name: "asc" } }),
  ]);
  return { items: rows, options };
}

export type PatientAgreementInput = { agreementId: string; memberNumber?: string | null; holderName?: string | null; validTo?: string | null };

export async function savePatientAgreement(s: AgreementSession, patientId: string, input: PatientAgreementInput) {
  requirePatientAccess(s, "edit");
  await patientInClinic(s, patientId);
  const agreement = await prisma.agreement.findFirst({
    where: { id: input.agreementId, clinicId: s.clinicId, active: true },
    select: { id: true, name: true },
  });
  if (!agreement) throw new AgreementError("Convenio no encontrado.", 404);
  if (input.validTo && !/^\d{4}-\d{2}-\d{2}$/.test(input.validTo)) throw new AgreementError("La fecha de término no es válida.");
  const data = { memberNumber: clean(input.memberNumber, 40), holderName: clean(input.holderName, 120), validTo: input.validTo || null, active: true };
  const row = await prisma.patientAgreement.upsert({
    where: { patientId_agreementId: { patientId, agreementId: agreement.id } },
    create: { ...data, clinicId: s.clinicId, patientId, agreementId: agreement.id, createdById: s.userId },
    update: data,
  });
  await AuditService.record({
    clinicId: s.clinicId,
    actorId: s.userId,
    module: "caja",
    action: "patient_agreement_saved",
    summary: `Asoció el convenio «${agreement.name}» a un paciente`,
    entityType: "patient",
    entityId: patientId,
  });
  return row;
}

export async function removePatientAgreement(s: AgreementSession, patientId: string, id: string) {
  requirePatientAccess(s, "edit");
  const row = await prisma.patientAgreement.findFirst({ where: { id, patientId, clinicId: s.clinicId }, include: { agreement: { select: { name: true } } } });
  if (!row) throw new AgreementError("Convenio del paciente no encontrado.", 404);
  await prisma.patientAgreement.update({ where: { id }, data: { active: false } });
  await AuditService.record({
    clinicId: s.clinicId,
    actorId: s.userId,
    module: "caja",
    action: "patient_agreement_removed",
    summary: `Quitó el convenio «${row.agreement.name}» de un paciente`,
    entityType: "patient",
    entityId: patientId,
  });
}

// ---------------------------------------------------------------------------
// Caja: convenios vigentes del paciente con sus tarifas del día
// ---------------------------------------------------------------------------

export async function checkoutAgreements(clinicId: string, patientId: string, date = chileDateString(new Date())) {
  const rows = await prisma.patientAgreement.findMany({
    where: { clinicId, patientId, active: true, agreement: { active: true } },
    include: { agreement: { include: { tariffs: { where: { active: true } } } } },
  });
  return rows
    .filter((r) => !r.validTo || r.validTo >= date)
    .map((r) => ({
      id: r.agreement.id,
      name: r.agreement.name,
      kind: r.agreement.kind,
      memberNumber: r.memberNumber,
      tariffs: r.agreement.tariffs
        .filter((t) => t.validFrom <= date && (!t.validTo || t.validTo >= date))
        .map((t) => ({
          id: t.id,
          treatmentId: t.treatmentId,
          price: t.price,
          coverageKind: t.coverageKind as CoverageKind,
          coverageValue: t.coverageValue,
          copay: t.copay,
          validFrom: t.validFrom,
          validTo: t.validTo,
        })),
    }));
}

// ---------------------------------------------------------------------------
// Cuentas por cobrar a las entidades
// ---------------------------------------------------------------------------

export type ReceivableFilter = { agreementId?: string | null; status?: ReceivableStatus | null; from?: Date | null; to?: Date | null };

export async function listReceivables(s: AgreementSession, f: ReceivableFilter) {
  if (!canSeeReceivables(s)) throw new AgreementError("Acceso denegado.", 403);
  const where = {
    clinicId: s.clinicId,
    ...(f.agreementId ? { agreementId: f.agreementId } : {}),
    ...(f.status ? { status: f.status } : {}),
    ...(f.from || f.to ? { createdAt: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lt: f.to } : {}) } } : {}),
  };
  const rows = await prisma.agreementReceivable.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 2000,
    include: { agreement: { select: { name: true, kind: true } } },
  });
  const saleIds = rows.map((r) => r.saleId);
  const patientIds = Array.from(new Set(rows.map((r) => r.patientId).filter((x): x is string => Boolean(x))));
  const [sales, patients, agreements] = await Promise.all([
    saleIds.length
      ? prisma.sale.findMany({ where: { id: { in: saleIds }, clinicId: s.clinicId }, select: { id: true, number: true, total: true, status: true } })
      : [],
    patientIds.length
      ? prisma.patient.findMany({ where: { id: { in: patientIds }, clinicId: s.clinicId }, select: { id: true, firstName: true, lastName: true, run: true } })
      : [],
    prisma.agreement.findMany({ where: { clinicId: s.clinicId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const saleById = new Map(sales.map((x) => [x.id, x]));
  const patientById = new Map(patients.map((p) => [p.id, p]));
  const items = rows.map((r) => {
    const p = r.patientId ? patientById.get(r.patientId) : null;
    const sale = saleById.get(r.saleId);
    return {
      id: r.id,
      agreementId: r.agreementId,
      agreementName: r.agreement.name,
      saleId: r.saleId,
      saleNumber: sale?.number ?? null,
      saleTotal: sale?.total ?? null,
      patientName: p ? `${p.firstName} ${p.lastName}`.trim() : null,
      patientRun: p?.run ?? null,
      memberNumber: r.memberNumber,
      amount: r.amount,
      status: r.status as ReceivableStatus,
      detail: r.detail as Array<{ description: string; quantity: number; agreement: number; patient: number; total: number }>,
      invoiceRef: r.invoiceRef,
      invoicedAt: r.invoicedAt?.toISOString() ?? null,
      dueDate: r.dueDate,
      paidAt: r.paidAt?.toISOString() ?? null,
      paidAmount: r.paidAmount,
      paymentRef: r.paymentRef,
      createdAt: r.createdAt.toISOString(),
    };
  });
  const byAgreement = new Map<string, { agreementId: string; name: string; count: number; pending: number; invoiced: number; paid: number }>();
  for (const i of items) {
    if (i.status === "VOIDED") continue;
    const g = byAgreement.get(i.agreementId) ?? { agreementId: i.agreementId, name: i.agreementName, count: 0, pending: 0, invoiced: 0, paid: 0 };
    g.count += 1;
    if (i.status === "PENDING") g.pending += i.amount;
    else if (i.status === "INVOICED") g.invoiced += i.amount;
    else g.paid += i.paidAmount ?? i.amount;
    byAgreement.set(i.agreementId, g);
  }
  return { items, byAgreement: Array.from(byAgreement.values()).sort((a, b) => b.pending + b.invoiced - (a.pending + a.invoiced)), agreements };
}

export type ReceivableAction =
  | { action: "invoice"; invoiceRef: string; invoicedAt?: string | null }
  | { action: "pay"; paidAmount?: number | null; paymentRef?: string | null; paidAt?: string | null }
  | { action: "reopen" };

export async function updateReceivable(s: AgreementSession, id: string, input: ReceivableAction) {
  requireAdmin(s);
  const r = await prisma.agreementReceivable.findFirst({
    where: { id, clinicId: s.clinicId },
    include: { agreement: { select: { name: true, paymentTermDays: true } } },
  });
  if (!r) throw new AgreementError("Cuenta por cobrar no encontrada.", 404);
  if (r.status === "VOIDED") throw new AgreementError("Esta cuenta se anuló junto con su cobro.", 409);
  const day = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : chileDateString(new Date()));
  let data: Record<string, unknown>;
  let summary: string;
  if (input.action === "invoice") {
    const ref = clean(input.invoiceRef, 40);
    if (!ref) throw new AgreementError("Escribe el número de la factura.");
    if (r.status === "PAID") throw new AgreementError("Esta cuenta ya está pagada.", 409);
    const invoiced = day(input.invoicedAt);
    data = {
      status: "INVOICED",
      invoiceRef: ref,
      invoicedAt: new Date(`${invoiced}T12:00:00Z`),
      dueDate: addDaysToDateString(invoiced, r.agreement.paymentTermDays),
    };
    summary = `Marcó como facturada (N.º ${ref}) una cuenta del convenio «${r.agreement.name}»`;
  } else if (input.action === "pay") {
    const paid = input.paidAmount ?? r.amount;
    if (!Number.isInteger(paid) || paid < 0 || paid > r.amount) throw new AgreementError("El monto pagado no es válido.");
    data = { status: "PAID", paidAmount: paid, paymentRef: clean(input.paymentRef, 60), paidAt: new Date(`${day(input.paidAt)}T12:00:00Z`) };
    summary = `Marcó como pagada (${paid}) una cuenta del convenio «${r.agreement.name}»`;
  } else {
    if (r.status === "PENDING") throw new AgreementError("Esta cuenta ya está por facturar.", 409);
    data = { status: "PENDING", invoiceRef: null, invoicedAt: null, dueDate: null, paidAt: null, paidAmount: null, paymentRef: null };
    summary = `Volvió a «por facturar» una cuenta del convenio «${r.agreement.name}»`;
  }
  const row = await prisma.agreementReceivable.update({ where: { id }, data: { ...data, updatedById: s.userId } });
  await audit(s, "agreement_receivable_updated", summary, r.agreementId, "caja");
  return row;
}
