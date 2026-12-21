/**
 * GC02 · Pagos y gastos fuera del turno de caja: proveedores, centros de costo, gastos (cuentas por pagar) con
 * respaldo privado, pago (también desde la caja, quedando ligado al egreso) y avisos de vencimiento (OP09).
 * Administración registra y paga; quien ve Reportes puede consultar. Todo filtra por sede y queda en el historial.
 */
import { prisma } from "@/lib/prisma";
import { addDaysToDateString, chileDateString } from "@/lib/chileTime";
import {
  DUE_ALERT_DAYS,
  EXPENSE_METHODS,
  NO_CATEGORY,
  dueState,
  needsDueAlert,
  summarize,
  type ExpenseMethod,
  type ExpenseStatus,
} from "@/lib/expenses/summary";
import { AuditService } from "@/server/audit/AuditService";
import { StorageService } from "@/server/storage/StorageService";
import { detectImagingType } from "@/server/imaging/fileSignature";
import { deleteImagingFile, getImagingFile, putImagingFile } from "@/server/imaging/imagingStorage";
import { addEntry, type CashSession } from "@/server/cash/CashService";

export type ExpenseSession = { userId: string; clinicId: string; role: string; permissions: readonly string[]; isSuperAdmin?: boolean };

export class ExpenseError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
    this.name = "ExpenseError";
  }
}

const isAdmin = (s: ExpenseSession) => s.role === "ADMIN" || s.isSuperAdmin === true;
const clean = (v: string | null | undefined, max: number) => (v?.trim() ? v.trim().slice(0, max) : null);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Carpeta privada de los respaldos de gastos (mismo almacenamiento privado que imagenología). */
const ATTACHMENT_FOLDER = "gastos";
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

function requireAdmin(s: ExpenseSession) {
  if (!isAdmin(s)) throw new ExpenseError("Solo Administración registra y paga gastos.", 403);
}
export function canSeeExpenses(s: ExpenseSession) {
  return isAdmin(s) || s.permissions.includes("REPORTES");
}
function requireView(s: ExpenseSession) {
  if (!canSeeExpenses(s)) throw new ExpenseError("Acceso denegado.", 403);
}

async function audit(s: ExpenseSession, action: string, summary: string, entityId?: string) {
  await AuditService.record({ clinicId: s.clinicId, actorId: s.userId, module: "caja", action, summary, entityType: "expense", entityId: entityId ?? null });
}

// ---------------------------------------------------------------------------
// Proveedores, centros de costo y categorías
// ---------------------------------------------------------------------------

export type SupplierInput = {
  name: string;
  taxId?: string | null;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  notes?: string | null;
  active?: boolean;
};

export async function listSuppliers(s: ExpenseSession, includeInactive = false) {
  requireView(s);
  const rows = await prisma.supplier.findMany({
    where: { clinicId: s.clinicId, ...(includeInactive ? {} : { active: true }) },
    orderBy: [{ active: "desc" }, { name: "asc" }],
  });
  const owed = await prisma.expense.groupBy({
    by: ["supplierId"],
    where: { clinicId: s.clinicId, status: "PENDING", supplierId: { in: rows.map((r) => r.id) } },
    _sum: { amount: true },
  });
  const byId = new Map(owed.map((o) => [o.supplierId, o._sum.amount ?? 0]));
  return rows.map((r) => ({ ...r, owed: byId.get(r.id) ?? 0 }));
}

function supplierData(input: SupplierInput) {
  const name = clean(input.name, 120);
  if (!name) throw new ExpenseError("Escribe el nombre del proveedor.");
  return {
    name,
    taxId: clean(input.taxId, 20),
    contactName: clean(input.contactName, 80),
    email: clean(input.email, 120),
    phone: clean(input.phone, 30),
    notes: clean(input.notes, 500),
  };
}

export async function saveSupplier(s: ExpenseSession, input: SupplierInput, id?: string) {
  requireAdmin(s);
  const data = supplierData(input);
  const clash = await prisma.supplier.findFirst({ where: { clinicId: s.clinicId, name: data.name, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
  if (clash) throw new ExpenseError("Ya hay un proveedor con ese nombre.", 409);
  if (id) {
    const current = await prisma.supplier.findFirst({ where: { id, clinicId: s.clinicId } });
    if (!current) throw new ExpenseError("Proveedor no encontrado.", 404);
    const row = await prisma.supplier.update({ where: { id }, data: { ...data, active: input.active ?? current.active } });
    await audit(s, "supplier_updated", `${input.active === false && current.active ? "Desactivó" : "Editó"} el proveedor «${row.name}»`, row.id);
    return row;
  }
  const row = await prisma.supplier.create({ data: { ...data, clinicId: s.clinicId } });
  await audit(s, "supplier_created", `Creó el proveedor «${row.name}»`, row.id);
  return row;
}

export async function listCostCenters(s: ExpenseSession, includeInactive = false) {
  requireView(s);
  return prisma.costCenter.findMany({
    where: { clinicId: s.clinicId, ...(includeInactive ? {} : { active: true }) },
    orderBy: [{ active: "desc" }, { name: "asc" }],
  });
}

export async function saveCostCenter(s: ExpenseSession, input: { name: string; active?: boolean }, id?: string) {
  requireAdmin(s);
  const name = clean(input.name, 80);
  if (!name) throw new ExpenseError("Escribe el nombre del centro de costo.");
  const clash = await prisma.costCenter.findFirst({ where: { clinicId: s.clinicId, name, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
  if (clash) throw new ExpenseError("Ya hay un centro de costo con ese nombre.", 409);
  if (id) {
    const current = await prisma.costCenter.findFirst({ where: { id, clinicId: s.clinicId } });
    if (!current) throw new ExpenseError("Centro de costo no encontrado.", 404);
    const row = await prisma.costCenter.update({ where: { id }, data: { name, active: input.active ?? current.active } });
    await audit(s, "cost_center_updated", `Editó el centro de costo «${row.name}»`, row.id);
    return row;
  }
  const row = await prisma.costCenter.create({ data: { clinicId: s.clinicId, name } });
  await audit(s, "cost_center_created", `Creó el centro de costo «${row.name}»`, row.id);
  return row;
}

const DEFAULT_CATEGORIES = ["Insumos", "Aseo", "Movilización", "Colación", "Pago a proveedor", "Otros"];

/** Categorías de gasto (las mismas de los egresos de caja). Si la sede no tiene, crea las de siempre. */
export async function listCategories(s: ExpenseSession) {
  requireView(s);
  let rows = await prisma.expenseCategory.findMany({ where: { clinicId: s.clinicId, active: true }, orderBy: { name: "asc" } });
  if (!rows.length) {
    await prisma.expenseCategory.createMany({ data: DEFAULT_CATEGORIES.map((n) => ({ clinicId: s.clinicId, name: n })), skipDuplicates: true });
    rows = await prisma.expenseCategory.findMany({ where: { clinicId: s.clinicId, active: true }, orderBy: { name: "asc" } });
  }
  return rows.map((r) => ({ id: r.id, name: r.name }));
}

export async function createCategory(s: ExpenseSession, rawName: string) {
  requireAdmin(s);
  const name = clean(rawName, 60);
  if (!name) throw new ExpenseError("Escribe el nombre de la categoría.");
  const row = await prisma.expenseCategory.upsert({
    where: { clinicId_name: { clinicId: s.clinicId, name } },
    create: { clinicId: s.clinicId, name },
    update: { active: true },
  });
  await audit(s, "expense_category_saved", `Agregó la categoría de gasto «${name}»`, row.id);
  return { id: row.id, name: row.name };
}

// ---------------------------------------------------------------------------
// Gastos
// ---------------------------------------------------------------------------

export type ExpenseInput = {
  supplierId?: string | null;
  categoryId?: string | null;
  costCenterId?: string | null;
  description: string;
  amount: number;
  date: string;
  dueDate?: string | null;
  documentRef?: string | null;
  notes?: string | null;
  /** Registrar ya pagado (fuera de la caja): fecha y medio. */
  paid?: { date: string; method: ExpenseMethod } | null;
};

async function references(s: ExpenseSession, input: Pick<ExpenseInput, "supplierId" | "categoryId" | "costCenterId">) {
  const [supplier, category, costCenter] = await Promise.all([
    input.supplierId ? prisma.supplier.findFirst({ where: { id: input.supplierId, clinicId: s.clinicId }, select: { id: true } }) : null,
    input.categoryId ? prisma.expenseCategory.findFirst({ where: { id: input.categoryId, clinicId: s.clinicId }, select: { id: true } }) : null,
    input.costCenterId ? prisma.costCenter.findFirst({ where: { id: input.costCenterId, clinicId: s.clinicId }, select: { id: true } }) : null,
  ]);
  if (input.supplierId && !supplier) throw new ExpenseError("Proveedor no encontrado.", 404);
  if (input.categoryId && !category) throw new ExpenseError("Categoría no encontrada.", 404);
  if (input.costCenterId && !costCenter) throw new ExpenseError("Centro de costo no encontrado.", 404);
}

function expenseData(input: ExpenseInput) {
  const description = clean(input.description, 200);
  if (!description) throw new ExpenseError("Escribe en qué se gastó.");
  if (!Number.isInteger(input.amount) || input.amount <= 0 || input.amount > 1_000_000_000) throw new ExpenseError("El monto no es válido.");
  if (!DAY.test(input.date)) throw new ExpenseError("La fecha del gasto no es válida.");
  if (input.dueDate && !DAY.test(input.dueDate)) throw new ExpenseError("El vencimiento no es válido.");
  if (input.dueDate && input.dueDate < input.date) throw new ExpenseError("El vencimiento no puede ser antes de la fecha del gasto.");
  return {
    supplierId: input.supplierId || null,
    categoryId: input.categoryId || null,
    costCenterId: input.costCenterId || null,
    description,
    amount: input.amount,
    date: input.date,
    dueDate: input.dueDate || null,
    documentRef: clean(input.documentRef, 60),
    notes: clean(input.notes, 500),
  };
}

export async function createExpense(s: ExpenseSession, input: ExpenseInput) {
  requireAdmin(s);
  const data = expenseData(input);
  await references(s, data);
  if (input.paid && (!DAY.test(input.paid.date) || !EXPENSE_METHODS.includes(input.paid.method)))
    throw new ExpenseError("Indica la fecha y el medio del pago.");
  const row = await prisma.expense.create({
    data: {
      ...data,
      clinicId: s.clinicId,
      createdById: s.userId,
      ...(input.paid ? { status: "PAID", paidDate: input.paid.date, method: input.paid.method } : { status: "PENDING" }),
    },
  });
  await audit(s, "expense_created", `Registró un gasto de ${row.amount} (${row.description})${row.status === "PAID" ? ", pagado" : ""}`, row.id);
  await sweepDueAlerts(new Date(), s.clinicId).catch(() => undefined);
  return row;
}

async function findExpense(s: ExpenseSession, id: string) {
  const row = await prisma.expense.findFirst({ where: { id, clinicId: s.clinicId } });
  if (!row) throw new ExpenseError("Gasto no encontrado.", 404);
  return row;
}

export async function updateExpense(s: ExpenseSession, id: string, input: ExpenseInput) {
  requireAdmin(s);
  const current = await findExpense(s, id);
  if (current.status === "VOIDED") throw new ExpenseError("El gasto está anulado.", 409);
  const data = expenseData(input);
  if (current.cashEntryId && data.amount !== current.amount) throw new ExpenseError("Se pagó desde la caja: el monto no se puede cambiar aquí.", 409);
  await references(s, data);
  // Si cambia el vencimiento, el aviso vuelve a quedar pendiente.
  const row = await prisma.expense.update({
    where: { id },
    data: { ...data, updatedById: s.userId, ...(data.dueDate !== current.dueDate ? { dueAlertAt: null } : {}) },
  });
  await audit(
    s,
    "expense_updated",
    `Editó un gasto (${row.description})${row.amount !== current.amount ? `: monto ${current.amount} → ${row.amount}` : ""}`,
    row.id,
  );
  return row;
}

/** Marca un gasto como pagado. Con `fromShift`, sale del turno de caja abierto como egreso ligado. */
export async function payExpense(s: ExpenseSession, id: string, input: { date?: string | null; method: ExpenseMethod; fromShift?: boolean }) {
  requireAdmin(s);
  const current = await findExpense(s, id);
  if (current.status !== "PENDING") throw new ExpenseError(current.status === "PAID" ? "Este gasto ya está pagado." : "El gasto está anulado.", 409);
  if (!EXPENSE_METHODS.includes(input.method)) throw new ExpenseError("Medio de pago no válido.");
  if (input.fromShift) {
    const supplier = current.supplierId ? await prisma.supplier.findUnique({ where: { id: current.supplierId }, select: { name: true } }) : null;
    await addEntry(s as CashSession, {
      type: "EXPENSE",
      amount: current.amount,
      method: input.method,
      description: `${supplier ? `${supplier.name}: ` : ""}${current.description}`.slice(0, 200),
      categoryId: current.categoryId,
      expenseId: current.id,
    });
  } else {
    const date = input.date && DAY.test(input.date) ? input.date : chileDateString(new Date());
    const moved = await prisma.expense.updateMany({
      where: { id, clinicId: s.clinicId, status: "PENDING" },
      data: { status: "PAID", paidDate: date, method: input.method, updatedById: s.userId },
    });
    if (!moved.count) throw new ExpenseError("Este gasto ya no está por pagar.", 409);
  }
  await audit(s, "expense_paid", `Pagó un gasto de ${current.amount} (${current.description})${input.fromShift ? " desde la caja" : ""}`, id);
  return findExpense(s, id);
}

export async function voidExpense(s: ExpenseSession, id: string) {
  requireAdmin(s);
  const current = await findExpense(s, id);
  if (current.status === "VOIDED") throw new ExpenseError("El gasto ya está anulado.", 409);
  if (current.cashEntryId) throw new ExpenseError("Se pagó desde la caja: es un egreso del turno y queda en su arqueo.", 409);
  await prisma.expense.update({ where: { id }, data: { status: "VOIDED", voidedAt: new Date(), updatedById: s.userId } });
  await audit(s, "expense_voided", `Anuló un gasto de ${current.amount} (${current.description})`, id);
}

export type ExpenseFilter = {
  from?: string | null;
  to?: string | null;
  status?: ExpenseStatus | null;
  supplierId?: string | null;
  categoryId?: string | null;
  costCenterId?: string | null;
};

export async function listExpenses(s: ExpenseSession, f: ExpenseFilter) {
  requireView(s);
  const where = {
    clinicId: s.clinicId,
    ...(f.from || f.to ? { date: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } } : {}),
    ...(f.status ? { status: f.status } : {}),
    ...(f.supplierId ? { supplierId: f.supplierId } : {}),
    ...(f.categoryId ? { categoryId: f.categoryId } : {}),
    ...(f.costCenterId ? { costCenterId: f.costCenterId } : {}),
  };
  const rows = await prisma.expense.findMany({
    where,
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 3000,
    include: { supplier: { select: { name: true } }, category: { select: { name: true } }, costCenter: { select: { name: true } } },
  });
  const today = chileDateString(new Date());
  const items = rows.map((r) => ({
    id: r.id,
    description: r.description,
    amount: r.amount,
    date: r.date,
    dueDate: r.dueDate,
    status: r.status as ExpenseStatus,
    paidDate: r.paidDate,
    method: r.method,
    documentRef: r.documentRef,
    notes: r.notes,
    supplierId: r.supplierId,
    supplierName: r.supplier?.name ?? null,
    categoryId: r.categoryId,
    categoryName: r.category?.name ?? null,
    costCenterId: r.costCenterId,
    costCenterName: r.costCenter?.name ?? null,
    hasAttachment: Boolean(r.attachmentKey),
    attachmentMime: r.attachmentKey ? r.attachmentMime : null,
    fromCash: Boolean(r.cashEntryId),
    due: dueState(r, today),
  }));
  return { items, summary: summarize(items.map((i) => ({ date: i.date, amount: i.amount, status: i.status, category: i.categoryName }))) };
}

/** Cuentas por pagar: pendientes, la que vence primero arriba (las sin vencimiento al final). Avisa las que corresponda. */
export async function listPayables(s: ExpenseSession) {
  requireView(s);
  await sweepDueAlerts(new Date(), s.clinicId).catch(() => undefined);
  const rows = await prisma.expense.findMany({
    where: { clinicId: s.clinicId, status: "PENDING" },
    include: { supplier: { select: { name: true } }, category: { select: { name: true } } },
    take: 1000,
  });
  const today = chileDateString(new Date());
  const items = rows
    .map((r) => ({
      id: r.id,
      description: r.description,
      amount: r.amount,
      date: r.date,
      dueDate: r.dueDate,
      supplierName: r.supplier?.name ?? null,
      categoryName: r.category?.name ?? NO_CATEGORY,
      due: dueState(r, today),
    }))
    .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
  const sum = (pred: (i: (typeof items)[number]) => boolean) => items.filter(pred).reduce((a, i) => a + i.amount, 0);
  return { items, totals: { all: sum(() => true), overdue: sum((i) => i.due === "overdue"), soon: sum((i) => i.due === "today" || i.due === "soon") } };
}

// ---------------------------------------------------------------------------
// Respaldo privado
// ---------------------------------------------------------------------------

export async function attachFile(s: ExpenseSession, id: string, buffer: Buffer) {
  requireAdmin(s);
  const current = await findExpense(s, id);
  if (buffer.length === 0) throw new ExpenseError("El archivo está vacío.");
  if (buffer.length > MAX_ATTACHMENT_BYTES) throw new ExpenseError("El archivo pesa más de 10 MB.", 413);
  const type = detectImagingType(buffer);
  if (!type) throw new ExpenseError("Sube el respaldo en PDF, JPG, PNG o WebP.", 415);
  const reservation = await StorageService.reserve({ clinicId: s.clinicId, category: "ATTACHMENT", sizeBytes: buffer.length, uploadedById: s.userId });
  let stored: Awaited<ReturnType<typeof putImagingFile>>;
  try {
    stored = await putImagingFile({ buffer, type, clinicId: s.clinicId, patientId: ATTACHMENT_FOLDER });
  } catch (error) {
    await StorageService.release(reservation);
    throw error;
  }
  await prisma.expense.update({
    where: { id },
    data: {
      attachmentKey: stored.storageKey,
      attachmentProvider: stored.storageProvider,
      attachmentMime: stored.mimeType,
      attachmentFileId: reservation,
      updatedById: s.userId,
    },
  });
  await StorageService.commit(reservation, { ...stored, ownerType: "Expense", ownerId: id }, { userId: s.userId, role: s.role });
  // El respaldo anterior se reemplaza: se libera su espacio.
  if (current.attachmentKey && current.attachmentProvider && current.attachmentMime) {
    await deleteImagingFile({ storageKey: current.attachmentKey, storageProvider: current.attachmentProvider, mimeType: current.attachmentMime }).catch(
      () => undefined,
    );
    if (current.attachmentFileId) await StorageService.release(current.attachmentFileId).catch(() => undefined);
  }
  await audit(s, "expense_attachment", `Subió el respaldo de un gasto (${current.description})`, id);
}

export async function readAttachment(s: ExpenseSession, id: string) {
  requireView(s);
  const row = await findExpense(s, id);
  if (!row.attachmentKey || !row.attachmentProvider || !row.attachmentMime) throw new ExpenseError("Este gasto no tiene respaldo.", 404);
  const buffer = await getImagingFile({ storageKey: row.attachmentKey, storageProvider: row.attachmentProvider, mimeType: row.attachmentMime });
  await audit(s, "expense_attachment_viewed", `Abrió el respaldo de un gasto (${row.description})`, id);
  return {
    buffer,
    mime: row.attachmentMime,
    name: `respaldo-${row.date}.${row.attachmentMime === "application/pdf" ? "pdf" : row.attachmentMime.split("/")[1]}`,
  };
}

// ---------------------------------------------------------------------------
// Avisos de vencimiento (OP09)
// ---------------------------------------------------------------------------

/**
 * Avisa a Administración (campana) los gastos por pagar que vencen en DUE_ALERT_DAYS días o ya vencieron, una vez
 * por gasto. La marca se pone antes de crear el aviso: si dos barridos corren a la vez, avisa uno solo.
 */
export async function sweepDueAlerts(now = new Date(), clinicId?: string) {
  const today = chileDateString(now);
  const limit = addDaysToDateString(today, DUE_ALERT_DAYS);
  const rows = await prisma.expense.findMany({
    where: { ...(clinicId ? { clinicId } : {}), status: "PENDING", dueAlertAt: null, dueDate: { not: null, lte: limit } },
    include: { supplier: { select: { name: true } } },
    take: 500,
  });
  let alerted = 0;
  for (const e of rows) {
    if (!needsDueAlert(e, today)) continue;
    const claimed = await prisma.expense.updateMany({ where: { id: e.id, dueAlertAt: null, status: "PENDING" }, data: { dueAlertAt: now } });
    if (!claimed.count) continue;
    const admins = await prisma.user.findMany({
      where: { role: "ADMIN", status: "ACTIVE", clinicMemberships: { some: { clinicId: e.clinicId, status: "ACTIVE" } } },
      select: { id: true },
    });
    if (!admins.length) continue;
    const state = dueState(e, today);
    const when = state === "overdue" ? `venció el ${e.dueDate}` : state === "today" ? "vence hoy" : `vence el ${e.dueDate}`;
    await prisma.internalAlert.create({
      data: {
        clinicId: e.clinicId,
        createdById: e.createdById,
        eventType: "CUSTOM",
        title: state === "overdue" ? "Cuenta por pagar vencida" : "Cuenta por pagar por vencer",
        message: `${e.supplier?.name ? `${e.supplier.name}: ` : ""}${e.description} por $${e.amount.toLocaleString("es-CL")} ${when}. Revísala en Caja › Gastos.`,
        referenceType: "EXPENSE",
        referenceId: e.id,
        recipients: {
          create: admins.map((a) => ({ userId: a.id, deliveryStatus: "SKIPPED" as const, deliveryError: "Aviso de vencimiento: solo en la campana." })),
        },
      },
    });
    alerted += 1;
  }
  return { checked: rows.length, alerted };
}
