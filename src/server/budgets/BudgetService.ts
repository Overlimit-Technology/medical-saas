import { fromBudget } from "@/lib/agenda/visitNote";
import { createHash, randomBytes } from "node:crypto";
import { Prisma, type Budget, type BudgetItem } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatRun } from "@/lib/run";
import { addDaysToDateString, chileDateString, chileStartOfDay, formatChile } from "@/lib/chileTime";
import {
  BUDGET_STATUS_LABEL,
  BudgetMathError,
  clp,
  computeBudget,
  effectiveStatus,
  exceedsDiscountLimit,
  pendingOf,
  type BudgetDiscount,
  type BudgetLineInput,
  type BudgetStatusValue,
} from "@/lib/budgets/budgetMath";
import { consentAnswerMatches } from "@/lib/consents/consentSigning";
import { fillBlocks, parseTemplateHtml, type Block } from "@/lib/documents/documentTemplate";
import { renderDocumentPdf } from "@/server/documents/documentPdf";
import { documentContext, savePatientDocument } from "@/server/documents/PatientDocumentsService";
import { getImagingFile } from "@/server/imaging/imagingStorage";
import { AuditService } from "@/server/audit/AuditService";
import { deliverEmail } from "@/server/notifications/mailer";
import { MessagingService } from "@/server/messaging/MessagingService";
import { publicAppUrl } from "@/server/appointments/actionLink";
import { authorize, cashSettings, createSale, isAdmin, type Authorization, type CashSession } from "@/server/cash/CashService";

/**
 * GC08 · Presupuestos de tratamiento: se arman con los ítems del plan por etapas y el precio del catálogo, con
 * descuentos que siguen el tope de la caja (sobre el tope autoriza un Administrador), vigencia y condiciones de
 * pago. Al enviarlo queda el PDF en Ficha › Documentos (plantilla BUDGET de PA07 si la sede tiene una) y un enlace
 * para que el paciente lo acepte, entero o por etapas. Al aceptarlo, las etapas quedan en un plan listo para
 * agendar y la caja muestra lo pendiente por presupuesto.
 */

export class BudgetError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: "AUTH_REQUIRED",
  ) {
    super(message);
  }
}

export type BudgetChannel = "email" | "whatsapp" | "portal";
export const MAX_VERIFY_ATTEMPTS = 5;
const DEFAULT_VALID_DAYS = 30;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const budgetLink = (token: string) => `${publicAppUrl()}/presupuesto/${token}`;

type BudgetWithItems = Budget & { items: BudgetItem[] };

/** Fin del día indicado (YYYY-MM-DD) en hora de Chile. */
function endOfChileDay(day: string) {
  return new Date(chileStartOfDay(addDaysToDateString(day, 1)).getTime() - 1);
}

function parseValidUntil(value: string | null | undefined, now = new Date()) {
  const day = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : addDaysToDateString(chileDateString(now), DEFAULT_VALID_DAYS);
  const date = endOfChileDay(day);
  if (Number.isNaN(date.getTime())) throw new BudgetError("La fecha de vigencia no es válida.");
  if (date.getTime() < now.getTime()) throw new BudgetError("La vigencia no puede quedar en el pasado.");
  if (date.getTime() > now.getTime() + 366 * 24 * 3600_000) throw new BudgetError("La vigencia no puede pasar de un año.");
  return date;
}

function parseDiscount(raw: unknown): BudgetDiscount | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Partial<BudgetDiscount>;
  if (d.kind !== "PERCENT" && d.kind !== "AMOUNT") return null;
  return { kind: d.kind, value: Number(d.value), reason: String(d.reason ?? "") };
}

const statusOf = (b: Pick<Budget, "status" | "validUntil">) => effectiveStatus(b.status as BudgetStatusValue, b.validUntil);

/** Pasa a «vencido» los presupuestos enviados que ya pasaron su vigencia sin respuesta. */
async function expireStale(where: Prisma.BudgetWhereInput) {
  await prisma.budget.updateMany({ where: { ...where, status: "SENT", validUntil: { lt: new Date() } }, data: { status: "EXPIRED" } });
}

/** Lo ya cobrado en la caja por cada ítem (sin contar cobros anulados ni devueltos). */
async function billedByItem(itemIds: string[]) {
  if (!itemIds.length) return new Map<string, number>();
  const rows = await prisma.saleItem.groupBy({
    by: ["budgetItemId"],
    where: { budgetItemId: { in: itemIds }, sale: { status: { notIn: ["VOIDED", "REFUNDED"] } } },
    _sum: { total: true },
  });
  return new Map(rows.filter((r) => r.budgetItemId).map((r) => [r.budgetItemId as string, r._sum.total ?? 0]));
}

function view(b: BudgetWithItems, billed?: Map<string, number>) {
  const status = statusOf(b);
  return {
    id: b.id,
    number: b.number,
    title: b.title,
    patientId: b.patientId,
    treatmentPlanId: b.treatmentPlanId,
    status,
    statusLabel: BUDGET_STATUS_LABEL[status],
    subtotal: b.subtotal,
    discountTotal: b.discountTotal,
    total: b.total,
    acceptedTotal: b.acceptedTotal,
    discount: parseDiscount(b.discount),
    validUntil: b.validUntil.toISOString(),
    validUntilDay: chileDateString(b.validUntil),
    paymentTerms: b.paymentTerms,
    notes: b.notes,
    documentId: b.documentId,
    sentAt: b.sentAt?.toISOString() ?? null,
    sentVia: b.sentVia,
    portalVisible: b.portalVisible,
    acceptedAt: b.acceptedAt?.toISOString() ?? null,
    acceptedVia: b.acceptedVia,
    acceptedName: b.acceptedName,
    rejectedAt: b.rejectedAt?.toISOString() ?? null,
    rejectReason: b.rejectReason,
    authorized: Boolean(b.authorizedById),
    createdAt: b.createdAt.toISOString(),
    items: b.items
      .slice()
      .sort((a, c) => a.position - c.position)
      .map((i) => {
        const done = billed?.get(i.id) ?? 0;
        return {
          id: i.id,
          treatmentId: i.treatmentId,
          stage: i.stage,
          description: i.description,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          discountAmount: i.discountAmount,
          total: i.total,
          accepted: Boolean(i.acceptedAt),
          billed: done,
          pending: i.acceptedAt ? pendingOf(i.total, done) : 0,
        };
      }),
  };
}

export type BudgetView = ReturnType<typeof view>;

async function findOwn(clinicId: string, id: string) {
  const b = await prisma.budget.findFirst({ where: { id, clinicId }, include: { items: true } });
  if (!b) throw new BudgetError("Presupuesto no encontrado.", 404);
  return b;
}

/** Plantilla de presupuesto de la sede (la más reciente con texto), si hay. */
async function budgetTemplate(clinicId: string) {
  return prisma.formTemplate.findFirst({
    where: { clinicId, templateType: "BUDGET", isActive: true, body: { not: null }, ownerDoctorId: null },
    orderBy: { updatedAt: "desc" },
    select: { id: true, name: true, body: true, version: true, includeLogo: true },
  });
}

const textBlock = (text: string, bold = false): Block => ({ kind: "p", align: "left", runs: [{ text, bold, italic: false }] }) as Block;

/** PDF del presupuesto: membrete, texto de la plantilla (o uno simple), tabla de ítems, totales y condiciones. */
async function renderBudgetPdf(b: BudgetWithItems, actor: { userId: string; role: string }, draft: boolean) {
  const template = await budgetTemplate(b.clinicId);
  const ctx = await documentContext({ clinicId: b.clinicId, patientId: b.patientId, treatmentPlanId: null, actor, includeLogo: template?.includeLogo ?? true });
  const values: Record<string, string | null> = {
    ...ctx.values,
    "presupuesto.numero": `N.º ${b.number}`,
    "presupuesto.total": clp(b.total),
    "presupuesto.vigencia": formatChile(b.validUntil, "date"),
    "presupuesto.condiciones": b.paymentTerms,
  };
  let blocks: Block[];
  if (template?.body) blocks = fillBlocks(parseTemplateHtml(template.body), values).blocks;
  else {
    const p = ctx.patient;
    blocks = [textBlock(`Paciente: ${p.firstName} ${p.lastName}`.trim() + (p.run ? ` · RUT ${formatRun(p.run)}` : ""))];
    if (b.title && !/^presupuesto n/i.test(b.title)) blocks.push(textBlock(b.title, true));
  }
  const items = b.items.slice().sort((a, c) => a.position - c.position);
  const hasStage = items.some((i) => i.stage);
  const columns = [
    ...(hasStage ? [{ label: "Etapa", weight: 16 }] : []),
    { label: "Detalle", weight: hasStage ? 36 : 50 },
    { label: "Cant.", weight: 8, align: "right" as const },
    { label: "Precio", weight: 14, align: "right" as const },
    { label: "Desc.", weight: 12, align: "right" as const },
    { label: "Total", weight: 14, align: "right" as const },
  ];
  const rows = items.map((i) => [
    ...(hasStage ? [i.stage ?? ""] : []),
    i.description,
    String(i.quantity),
    clp(i.unitPrice),
    i.discountAmount ? `-${clp(i.discountAmount)}` : "",
    clp(i.total),
  ]);
  const totals = [
    { label: "Subtotal", value: clp(b.subtotal) },
    ...(b.discountTotal ? [{ label: "Descuentos", value: `-${clp(b.discountTotal)}` }] : []),
    { label: "Total", value: clp(b.total), bold: true },
  ];
  const after: Block[] = [];
  if (b.paymentTerms) after.push(textBlock("Condiciones de pago", true), textBlock(b.paymentTerms));
  if (b.notes) after.push(textBlock("Observaciones", true), textBlock(b.notes));
  after.push(
    textBlock(
      `Válido hasta el ${formatChile(b.validUntil, "date")}. Los precios de este presupuesto se mantienen durante su vigencia aunque cambie la lista de precios.`,
    ),
  );
  const pdf = renderDocumentPdf({
    letterhead: ctx.letterhead,
    title: `Presupuesto N.º ${b.number}`,
    blocks,
    table: { columns, rows, totals },
    after,
    draft,
    issuedLabel: `Emitido el ${formatChile(ctx.now, "date")}`,
  });
  return { pdf, template, patient: ctx.patient, clinic: ctx.clinic };
}

/** Deja las etapas aceptadas en un plan del paciente (el del presupuesto o uno nuevo): quedan listas para agendar. */
async function ensurePlan(tx: Prisma.TransactionClient, b: BudgetWithItems, acceptedIds: Set<string>, actorId: string | null) {
  const treatmentIds = Array.from(new Set(b.items.filter((i) => acceptedIds.has(i.id) && i.treatmentId).map((i) => i.treatmentId as string)));
  if (!treatmentIds.length) return b.treatmentPlanId;
  const valid = await tx.treatment.findMany({ where: { id: { in: treatmentIds }, clinicId: b.clinicId }, select: { id: true } });
  if (!valid.length) return b.treatmentPlanId;
  let planId = b.treatmentPlanId;
  if (planId) {
    const plan = await tx.treatmentPlan.findFirst({
      where: { id: planId, clinicId: b.clinicId, patientId: b.patientId, status: "ACTIVE" },
      select: { id: true },
    });
    if (!plan) planId = null;
  }
  if (!planId) {
    const plan = await tx.treatmentPlan.create({
      data: {
        clinicId: b.clinicId,
        patientId: b.patientId,
        name: b.title.slice(0, 120),
        notes: fromBudget(b.number),
        startsAt: new Date(),
        createdBy: actorId,
        status: "ACTIVE",
      },
      select: { id: true },
    });
    planId = plan.id;
  }
  const existing = await tx.treatmentPlanTreatment.findMany({ where: { planId }, select: { treatmentId: true, position: true } });
  const have = new Set(existing.map((e) => e.treatmentId));
  let position = existing.reduce((m, e) => Math.max(m, e.position), -1) + 1;
  for (const t of valid) {
    if (have.has(t.id)) continue;
    await tx.treatmentPlanTreatment.create({ data: { planId, treatmentId: t.id, position: position++ } });
  }
  return planId;
}

type Respond = {
  action: "accept" | "reject";
  itemIds?: string[] | null;
  name?: string | null;
  reason?: string | null;
  via: "PORTAL" | "LINK" | "STAFF";
  ip?: string | null;
  actorId?: string | null;
};

/** Aceptar (todo o por etapas) o rechazar un presupuesto enviado y vigente. Solo responde una vez. */
async function respond(b: BudgetWithItems, input: Respond) {
  const status = statusOf(b);
  if (status === "EXPIRED") throw new BudgetError("Este presupuesto venció. Pide uno nuevo a la clínica.", 410);
  if (status === "ACCEPTED" || status === "REJECTED") throw new BudgetError("Este presupuesto ya tiene respuesta.", 409);
  if (status !== "SENT") throw new BudgetError("Este presupuesto todavía no se envía.", 409);
  const now = new Date();
  const name = input.name?.trim().slice(0, 120) || null;
  if (input.via !== "STAFF" && (!name || name.length < 3)) throw new BudgetError("Escribe tu nombre completo.");

  if (input.action === "reject") {
    const reason = input.reason?.trim().slice(0, 500) || null;
    const res = await prisma.budget.updateMany({
      where: { id: b.id, status: "SENT" },
      data: { status: "REJECTED", rejectedAt: now, rejectReason: reason, acceptedName: name, acceptedVia: input.via, acceptedIp: input.ip ?? null },
    });
    if (!res.count) throw new BudgetError("Este presupuesto ya tiene respuesta.", 409);
    await AuditService.record({
      clinicId: b.clinicId,
      actorId: input.actorId ?? null,
      actorName: input.actorId ? undefined : (name ?? "Paciente"),
      module: "ficha",
      action: "budget_rejected",
      entityType: "patient",
      entityId: b.patientId,
      summary: `${input.via === "STAFF" ? "Registró el rechazo del" : "El paciente rechazó el"} presupuesto N.º ${b.number}${reason ? ` (motivo: ${reason})` : ""}`,
    });
    return { status: "REJECTED" as const };
  }

  const all = b.items.map((i) => i.id);
  const wanted = input.itemIds?.length ? input.itemIds.filter((id) => all.includes(id)) : all;
  if (!wanted.length) throw new BudgetError("Elige al menos una etapa para aceptar.");
  const acceptedIds = new Set(wanted);
  const acceptedTotal = b.items.filter((i) => acceptedIds.has(i.id)).reduce((a, i) => a + i.total, 0);
  await prisma.$transaction(
    async (tx) => {
      const res = await tx.budget.updateMany({
        where: { id: b.id, status: "SENT" },
        data: {
          status: "ACCEPTED",
          acceptedAt: now,
          acceptedTotal,
          acceptedVia: input.via,
          acceptedName: name,
          acceptedIp: input.ip ?? null,
          acceptedById: input.actorId ?? null,
        },
      });
      if (!res.count) throw new BudgetError("Este presupuesto ya tiene respuesta.", 409);
      await tx.budgetItem.updateMany({ where: { budgetId: b.id, id: { in: wanted } }, data: { acceptedAt: now } });
      const planId = await ensurePlan(tx, b, acceptedIds, input.actorId ?? null);
      if (planId !== b.treatmentPlanId) await tx.budget.update({ where: { id: b.id }, data: { treatmentPlanId: planId } });
    },
    { timeout: 20_000, maxWait: 10_000 },
  );
  const partial = wanted.length < all.length;
  await AuditService.record({
    clinicId: b.clinicId,
    actorId: input.actorId ?? null,
    actorName: input.actorId ? undefined : (name ?? "Paciente"),
    module: "ficha",
    action: "budget_accepted",
    entityType: "patient",
    entityId: b.patientId,
    summary: `${input.via === "STAFF" ? "Registró la aceptación del" : `El paciente aceptó (${input.via === "PORTAL" ? "portal" : "enlace"}) el`} presupuesto N.º ${b.number}${partial ? ` en ${wanted.length} de ${all.length} etapas` : ""} por ${clp(acceptedTotal)}`,
  });
  return { status: "ACCEPTED" as const, acceptedTotal };
}

/** Lo que ve el paciente (enlace o portal): sin datos internos. */
function patientView(b: BudgetWithItems, clinicName: string) {
  const v = view(b);
  return {
    id: v.id,
    number: v.number,
    title: v.title,
    clinicName,
    status: v.status,
    statusLabel: v.statusLabel,
    subtotal: v.subtotal,
    discountTotal: v.discountTotal,
    total: v.total,
    acceptedTotal: v.acceptedTotal,
    validUntil: v.validUntil,
    paymentTerms: v.paymentTerms,
    notes: v.notes,
    acceptedAt: v.acceptedAt,
    rejectedAt: v.rejectedAt,
    documentId: v.documentId,
    items: v.items.map((i) => ({
      id: i.id,
      stage: i.stage,
      description: i.description,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      discountAmount: i.discountAmount,
      total: i.total,
      accepted: i.accepted,
    })),
  };
}

async function findByToken(token: string) {
  if (!token || token.length < 20 || token.length > 100) throw new BudgetError("Este enlace no es válido.", 404);
  const b = await prisma.budget.findUnique({ where: { tokenHash: hashToken(token) }, include: { items: true } });
  if (!b) throw new BudgetError("Este enlace no es válido.", 404);
  if (b.failedAttempts >= MAX_VERIFY_ATTEMPTS) throw new BudgetError("El enlace se bloqueó por demasiados intentos. Pide uno nuevo a la clínica.", 423);
  return b;
}

async function checkIdentity(b: BudgetWithItems, answer: string) {
  const patient = await prisma.patient.findFirst({ where: { id: b.patientId, clinicId: b.clinicId }, select: { birthDate: true, run: true, firstName: true } });
  if (!patient) throw new BudgetError("Este enlace no es válido.", 404);
  if (consentAnswerMatches(answer, patient)) return patient;
  const updated = await prisma.budget.update({ where: { id: b.id }, data: { failedAttempts: { increment: 1 } }, select: { failedAttempts: true } });
  if (updated.failedAttempts >= MAX_VERIFY_ATTEMPTS) throw new BudgetError("El enlace se bloqueó por demasiados intentos. Pide uno nuevo a la clínica.", 423);
  const left = MAX_VERIFY_ATTEMPTS - updated.failedAttempts;
  throw new BudgetError(`El dato no coincide con la ficha. Te quedan ${left} intento${left === 1 ? "" : "s"}.`, 403);
}

export type SaveBudgetInput = {
  id?: string | null;
  patientId: string;
  treatmentPlanId?: string | null;
  title?: string | null;
  lines: BudgetLineInput[];
  discount?: BudgetDiscount | null;
  validUntil?: string | null;
  paymentTerms?: string | null;
  notes?: string | null;
  authorization?: Authorization;
};

export const BudgetService = {
  /** Lo necesario para armar un presupuesto: catálogo con precios, planes del paciente y tope de descuento. */
  async setup(s: CashSession, patientId: string) {
    const patient = await prisma.patient.findFirst({ where: { id: patientId, clinicId: s.clinicId }, select: { id: true } });
    if (!patient) throw new BudgetError("Paciente no encontrado.", 404);
    const [treatments, plans, settings] = await Promise.all([
      prisma.treatment.findMany({ where: { clinicId: s.clinicId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, price: true } }),
      prisma.treatmentPlan.findMany({
        where: { clinicId: s.clinicId, patientId, status: "ACTIVE" },
        orderBy: { startsAt: "desc" },
        select: {
          id: true,
          name: true,
          treatments: { orderBy: { position: "asc" }, select: { treatment: { select: { id: true, name: true, price: true } } } },
        },
      }),
      cashSettings(s.clinicId),
    ]);
    return {
      treatments: treatments.map((t) => ({ id: t.id, name: t.name, price: Math.round(Number(t.price)) })),
      plans: plans.map((p) => ({
        id: p.id,
        name: p.name,
        // Cada tratamiento del plan es una etapa, en el orden del plan.
        lines: p.treatments.map((x, i) => ({
          treatmentId: x.treatment.id,
          stage: `Etapa ${i + 1}`,
          description: x.treatment.name,
          quantity: 1,
          unitPrice: Math.round(Number(x.treatment.price)),
        })),
      })),
      discountLimitPercent: settings.discountLimitPercent,
      isAdmin: isAdmin(s),
      defaultValidUntil: addDaysToDateString(chileDateString(new Date()), DEFAULT_VALID_DAYS),
    };
  },

  async list(clinicId: string, patientId: string) {
    await expireStale({ clinicId, patientId });
    const rows = await prisma.budget.findMany({ where: { clinicId, patientId }, orderBy: { createdAt: "desc" }, include: { items: true }, take: 100 });
    const billed = await billedByItem(rows.flatMap((r) => r.items.filter((i) => i.acceptedAt).map((i) => i.id)));
    return rows.map((r) => view(r, billed));
  },

  async get(clinicId: string, id: string) {
    await expireStale({ clinicId, id });
    const b = await findOwn(clinicId, id);
    return view(b, await billedByItem(b.items.map((i) => i.id)));
  },

  /** Crea o edita un borrador. Revisa precios, descuentos y el tope de la caja (sobre el tope autoriza un Administrador). */
  async save(s: CashSession, input: SaveBudgetInput) {
    const patient = await prisma.patient.findFirst({ where: { id: input.patientId, clinicId: s.clinicId }, select: { id: true } });
    if (!patient) throw new BudgetError("Paciente no encontrado.", 404);
    const existing = input.id ? await findOwn(s.clinicId, input.id) : null;
    if (existing && existing.patientId !== input.patientId) throw new BudgetError("Presupuesto no encontrado.", 404);
    if (existing && existing.status !== "DRAFT") throw new BudgetError("Solo se puede editar un borrador. Este ya se envió.", 409);
    if (input.treatmentPlanId) {
      const plan = await prisma.treatmentPlan.findFirst({
        where: { id: input.treatmentPlanId, clinicId: s.clinicId, patientId: input.patientId },
        select: { id: true },
      });
      if (!plan) throw new BudgetError("El plan no es de este paciente.");
    }
    const treatmentIds = Array.from(new Set(input.lines.map((l) => l.treatmentId).filter((x): x is string => Boolean(x))));
    if (treatmentIds.length) {
      const found = await prisma.treatment.count({ where: { id: { in: treatmentIds }, clinicId: s.clinicId } });
      if (found !== treatmentIds.length) throw new BudgetError("Un tratamiento del presupuesto no existe en esta sede.");
    }
    let totals: ReturnType<typeof computeBudget>;
    try {
      totals = computeBudget(input.lines, input.discount);
    } catch (error) {
      if (error instanceof BudgetMathError) throw new BudgetError(error.message);
      throw error;
    }
    const validUntil = parseValidUntil(input.validUntil);

    // Mismas reglas que la caja: sobre el tope de descuento, autoriza un Administrador.
    let authorizedById: string | null = null;
    if (totals.discountTotal > 0) {
      const { discountLimitPercent } = await cashSettings(s.clinicId);
      if (exceedsDiscountLimit(totals.discountPercent, discountLimitPercent)) {
        try {
          authorizedById = await authorize(s, input.authorization, `budget discount ${totals.discountPercent.toFixed(1)}%`);
        } catch (error) {
          const message = error instanceof Error ? error.message : "Esta acción necesita la autorización de un Administrador.";
          throw new BudgetError(
            `El descuento (${totals.discountPercent.toFixed(1)} %) pasa el tope de ${discountLimitPercent} %. ${message}`,
            403,
            "AUTH_REQUIRED",
          );
        }
      }
    }

    const data = {
      treatmentPlanId: input.treatmentPlanId || null,
      subtotal: totals.subtotal,
      discountTotal: totals.discountTotal,
      total: totals.total,
      discount: input.discount ? (input.discount as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
      validUntil,
      paymentTerms: input.paymentTerms?.trim().slice(0, 600) || null,
      notes: input.notes?.trim().slice(0, 1000) || null,
      authorizedById,
    };
    const items = totals.lines.map((l, position) => ({
      position,
      treatmentId: l.treatmentId,
      stage: l.stage,
      description: l.description,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      discountAmount: l.discountAmount,
      total: l.total,
    }));

    let saved: BudgetWithItems | null = null;
    if (existing) {
      saved = await prisma.$transaction(
        async (tx) => {
          await tx.budgetItem.deleteMany({ where: { budgetId: existing.id } });
          return tx.budget.update({
            where: { id: existing.id },
            data: { ...data, title: input.title?.trim().slice(0, 120) || existing.title, items: { create: items } },
            include: { items: true },
          });
        },
        { timeout: 20_000, maxWait: 10_000 },
      );
    } else {
      for (let attempt = 0; attempt < 4 && !saved; attempt++) {
        try {
          saved = await prisma.$transaction(
            async (tx) => {
              const last = await tx.budget.aggregate({ where: { clinicId: s.clinicId }, _max: { number: true } });
              const number = (last._max.number ?? 0) + 1;
              return tx.budget.create({
                data: {
                  ...data,
                  clinicId: s.clinicId,
                  patientId: input.patientId,
                  number,
                  title: input.title?.trim().slice(0, 120) || `Presupuesto N.º ${number}`,
                  createdById: s.userId,
                  items: { create: items },
                },
                include: { items: true },
              });
            },
            { timeout: 20_000, maxWait: 10_000 },
          );
        } catch (error) {
          // Dos presupuestos al mismo tiempo pueden pedir el mismo correlativo: se reintenta.
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && attempt < 3) continue;
          throw error;
        }
      }
      if (!saved) throw new BudgetError("No se pudo crear el presupuesto. Prueba de nuevo.", 500);
    }
    await AuditService.record({
      clinicId: s.clinicId,
      actorId: s.userId,
      module: "ficha",
      action: existing ? "budget_updated" : "budget_created",
      entityType: "patient",
      entityId: input.patientId,
      summary: `${existing ? "Editó" : "Creó"} el presupuesto N.º ${saved.number} por ${clp(saved.total)}${saved.discountTotal ? ` (descuento ${clp(saved.discountTotal)}${authorizedById && authorizedById !== s.userId ? ", autorizado por un Administrador" : ""})` : ""}`,
    });
    return view(saved);
  },

  /** Borra un borrador (lo enviado no se borra: queda con su estado). */
  async discard(s: CashSession, id: string) {
    const b = await findOwn(s.clinicId, id);
    if (b.status !== "DRAFT") throw new BudgetError("Solo se puede borrar un borrador.", 409);
    await prisma.budget.delete({ where: { id: b.id } });
    await AuditService.record({
      clinicId: s.clinicId,
      actorId: s.userId,
      module: "ficha",
      action: "budget_discarded",
      entityType: "patient",
      entityId: b.patientId,
      summary: `Borró el borrador del presupuesto N.º ${b.number}`,
    });
  },

  /** PDF: vista previa del borrador o el documento enviado. */
  async file(s: CashSession, id: string) {
    const b = await findOwn(s.clinicId, id);
    if (b.documentId) {
      const doc = await prisma.patientDocument.findFirst({ where: { id: b.documentId, clinicId: s.clinicId, deletedAt: null } });
      if (doc) return { buffer: await getImagingFile(doc), name: `Presupuesto ${b.number}` };
    }
    const { pdf } = await renderBudgetPdf(b, s, b.status === "DRAFT");
    return { buffer: pdf, name: `Presupuesto ${b.number}` };
  },

  /**
   * Envía el presupuesto: congela el PDF (queda en Ficha › Documentos), crea el enlace para aceptarlo y lo manda por
   * los canales elegidos. Reenviar crea un enlace nuevo (el anterior deja de servir).
   */
  async send(s: CashSession, input: { id: string; via: BudgetChannel[] }) {
    await expireStale({ clinicId: s.clinicId, id: input.id });
    const b = await findOwn(s.clinicId, input.id);
    if (b.status !== "DRAFT" && b.status !== "SENT")
      throw new BudgetError(`No se puede enviar un presupuesto ${BUDGET_STATUS_LABEL[statusOf(b)].toLowerCase()}.`, 409);
    if (b.validUntil.getTime() < Date.now()) throw new BudgetError("La vigencia ya pasó: crea un presupuesto nuevo.", 409);
    const via = Array.from(new Set(input.via));
    if (!via.length) throw new BudgetError("Elige cómo enviarlo.");

    let documentId = b.documentId;
    let pdf: Buffer | null = null;
    const rendered = await renderBudgetPdf(b, s, false);
    if (!documentId) {
      pdf = rendered.pdf;
      const doc = await savePatientDocument({
        clinicId: s.clinicId,
        patientId: b.patientId,
        pdf,
        title: `Presupuesto N.º ${b.number}`,
        templateId: rendered.template?.id ?? null,
        templateVersion: rendered.template?.version ?? null,
        templateType: "BUDGET",
        status: "ISSUED",
        treatmentPlanId: b.treatmentPlanId,
        actor: s,
      });
      documentId = doc.id;
    } else {
      const doc = await prisma.patientDocument.findFirst({ where: { id: documentId, clinicId: s.clinicId } });
      pdf = doc ? await getImagingFile(doc) : rendered.pdf;
    }

    const token = randomBytes(32).toString("base64url");
    const url = budgetLink(token);
    const patient = rendered.patient;
    const clinicName = rendered.clinic.name;
    const validLabel = formatChile(b.validUntil, "date");
    const sent: BudgetChannel[] = [];
    const errors: string[] = [];

    // El enlace se guarda antes de avisar, para que funcione apenas llegue el mensaje.
    await prisma.budget.update({ where: { id: b.id }, data: { tokenHash: hashToken(token), failedAttempts: 0, documentId } });

    if (via.includes("email")) {
      if (!patient.email) errors.push("El paciente no tiene correo registrado.");
      else {
        try {
          await deliverEmail({
            to: patient.email,
            subject: `Presupuesto N.º ${b.number} · ${clinicName}`,
            text: `Hola ${patient.firstName}:\n\n${clinicName} te envía el presupuesto N.º ${b.number} por ${clp(b.total)}. Lo encuentras adjunto en PDF.\n\nPuedes revisarlo y aceptarlo (completo o por etapas) aquí: ${url}\n\nEs válido hasta el ${validLabel}.\n\nSaludos,\n${clinicName}`,
            attachments: [{ filename: `Presupuesto-${b.number}.pdf`, content: pdf, contentType: "application/pdf" }],
          });
          sent.push("email");
        } catch (error) {
          errors.push(error instanceof Error ? `Correo: ${error.message}` : "No se pudo enviar el correo.");
        }
      }
    }
    if (via.includes("whatsapp")) {
      try {
        const result = await MessagingService.send({
          clinicId: s.clinicId,
          patientId: b.patientId,
          channel: "whatsapp",
          template: "presupuesto_enviado",
          variables: [patient.firstName, clinicName, `Presupuesto N.º ${b.number}`, url, validLabel],
          purpose: "presupuesto",
          createdByUserId: s.userId,
        });
        if (result.status === "SENT" || result.status === "QUEUED") sent.push("whatsapp");
        else errors.push(`WhatsApp: ${result.reason ?? "no se pudo enviar"}.`);
      } catch (error) {
        errors.push(error instanceof Error ? `WhatsApp: ${error.message}` : "No se pudo enviar por WhatsApp.");
      }
    }
    if (via.includes("portal")) {
      await prisma.patientDocument.update({ where: { id: documentId }, data: { portalVisible: true } });
      sent.push("portal");
    }

    const now = new Date();
    await prisma.budget.update({
      where: { id: b.id },
      data: { status: "SENT", sentAt: now, sentVia: Array.from(new Set([...b.sentVia, ...sent])), ...(via.includes("portal") ? { portalVisible: true } : {}) },
    });
    if (sent.some((c) => c !== "portal"))
      await prisma.patientDocument.update({ where: { id: documentId }, data: { status: "SENT", sentAt: now, sentVia: sent } }).catch(() => null);
    const label: Record<BudgetChannel, string> = { email: "correo", whatsapp: "WhatsApp", portal: "el portal" };
    await AuditService.record({
      clinicId: s.clinicId,
      actorId: s.userId,
      module: "ficha",
      action: "budget_sent",
      entityType: "patient",
      entityId: b.patientId,
      summary: `Envió el presupuesto N.º ${b.number} por ${clp(b.total)}${sent.length ? ` (${sent.map((c) => label[c]).join(", ")})` : " (solo el enlace)"}`,
    });
    return { url, sent, errors, documentId };
  },

  /** La recepción registra la respuesta que el paciente dio en persona o por teléfono. */
  async staffRespond(s: CashSession, input: { id: string; action: "accept" | "reject"; itemIds?: string[] | null; reason?: string | null }) {
    await expireStale({ clinicId: s.clinicId, id: input.id });
    const b = await findOwn(s.clinicId, input.id);
    return respond(b, { action: input.action, itemIds: input.itemIds, reason: input.reason, via: "STAFF", actorId: s.userId });
  },

  // --- Enlace público -------------------------------------------------------------------------------------------

  async publicInfo(token: string) {
    const b = await findByToken(token);
    const [clinic, patient] = await Promise.all([
      prisma.clinic.findUnique({ where: { id: b.clinicId }, select: { name: true, logo: true, settings: { select: { logoBase64: true } } } }),
      prisma.patient.findFirst({ where: { id: b.patientId, clinicId: b.clinicId }, select: { birthDate: true } }),
    ]);
    return {
      clinicName: clinic?.name ?? "",
      clinicLogo: clinic?.logo ?? clinic?.settings?.logoBase64 ?? null,
      number: b.number,
      verifyWith: patient?.birthDate ? ("birthDate" as const) : ("run" as const),
    };
  },

  async publicVerify(token: string, answer: string) {
    await expireStale({ tokenHash: hashToken(token) });
    const b = await findByToken(token);
    const patient = await checkIdentity(b, answer);
    const clinic = await prisma.clinic.findUnique({ where: { id: b.clinicId }, select: { name: true } });
    return { patientFirstName: patient.firstName, budget: patientView(b, clinic?.name ?? "") };
  },

  async publicRespond(
    token: string,
    input: { answer: string; action: "accept" | "reject"; itemIds?: string[] | null; name?: string | null; reason?: string | null; ip?: string | null },
  ) {
    await expireStale({ tokenHash: hashToken(token) });
    const b = await findByToken(token);
    await checkIdentity(b, input.answer);
    return respond(b, { ...input, via: "LINK" });
  },

  async publicFile(token: string, answer: string) {
    const b = await findByToken(token);
    await checkIdentity(b, answer);
    const doc = b.documentId ? await prisma.patientDocument.findFirst({ where: { id: b.documentId, clinicId: b.clinicId, deletedAt: null } }) : null;
    if (!doc) throw new BudgetError("El PDF no está disponible.", 404);
    return { buffer: await getImagingFile(doc), name: `Presupuesto ${b.number}` };
  },

  // --- Portal del paciente --------------------------------------------------------------------------------------

  async portalList(clinicId: string, patientId: string) {
    await expireStale({ clinicId, patientId });
    const [rows, clinic] = await Promise.all([
      prisma.budget.findMany({
        where: { clinicId, patientId, portalVisible: true, status: { not: "DRAFT" } },
        orderBy: { sentAt: "desc" },
        include: { items: true },
        take: 30,
      }),
      prisma.clinic.findUnique({ where: { id: clinicId }, select: { name: true } }),
    ]);
    return rows.map((r) => patientView(r, clinic?.name ?? ""));
  },

  async portalRespond(
    clinicId: string,
    patientId: string,
    id: string,
    input: { action: "accept" | "reject"; itemIds?: string[] | null; name?: string | null; reason?: string | null; ip?: string | null },
  ) {
    await expireStale({ clinicId, id });
    const b = await prisma.budget.findFirst({ where: { id, clinicId, patientId, portalVisible: true }, include: { items: true } });
    if (!b) throw new BudgetError("Presupuesto no encontrado.", 404);
    return respond(b, { ...input, via: "PORTAL" });
  },

  // --- Caja -------------------------------------------------------------------------------------------------------

  /** Presupuestos aceptados con etapas por cobrar (lo pendiente por presupuesto). */
  async pendingForCaja(clinicId: string) {
    const rows = await prisma.budget.findMany({ where: { clinicId, status: "ACCEPTED" }, orderBy: { acceptedAt: "asc" }, include: { items: true }, take: 300 });
    const billed = await billedByItem(rows.flatMap((r) => r.items.filter((i) => i.acceptedAt).map((i) => i.id)));
    const withPending = rows
      .map((r) => view(r, billed))
      .map((v) => ({ ...v, pending: v.items.reduce((a, i) => a + i.pending, 0) }))
      .filter((v) => v.pending > 0);
    const ids = Array.from(new Set(withPending.map((v) => v.patientId)));
    const patients = ids.length
      ? await prisma.patient.findMany({ where: { id: { in: ids }, clinicId }, select: { id: true, firstName: true, lastName: true, phone: true } })
      : [];
    const byId = new Map(patients.map((p) => [p.id, p]));
    return withPending.map((v) => {
      const p = byId.get(v.patientId);
      return {
        id: v.id,
        number: v.number,
        title: v.title,
        patientId: v.patientId,
        patientName: p ? `${p.firstName} ${p.lastName}`.trim() : "Paciente",
        phone: p?.phone ?? null,
        acceptedAt: v.acceptedAt,
        acceptedTotal: v.acceptedTotal,
        pending: v.pending,
        items: v.items
          .filter((i) => i.pending > 0)
          .map((i) => ({ id: i.id, stage: i.stage, description: i.description, total: i.total, billed: i.billed, pending: i.pending })),
      };
    });
  },

  /**
   * Cobra en la caja etapas aceptadas: crea el cobro con lo pendiente de cada ítem (al precio del presupuesto, sin
   * pedir otra vez la autorización del descuento) y lo deja listo para pagar o abonar.
   */
  async charge(s: CashSession, input: { id: string; itemIds?: string[] | null }) {
    const b = await findOwn(s.clinicId, input.id);
    if (b.status !== "ACCEPTED") throw new BudgetError("Solo se cobra un presupuesto aceptado.", 409);
    const billed = await billedByItem(b.items.map((i) => i.id));
    const pick = input.itemIds?.length ? new Set(input.itemIds) : null;
    const items = b.items
      .filter((i) => i.acceptedAt && (!pick || pick.has(i.id)))
      .sort((a, c) => a.position - c.position)
      .map((i) => ({ item: i, pending: pendingOf(i.total, billed.get(i.id) ?? 0) }))
      .filter((x) => x.pending > 0);
    if (!items.length) throw new BudgetError("No queda nada por cobrar en las etapas elegidas.", 409);
    const sale = await createSale(s, {
      patientId: b.patientId,
      items: items.map(({ item, pending }) => ({
        treatmentId: item.treatmentId,
        description: `${item.stage ? `${item.stage} · ` : ""}${item.description} (presupuesto N.º ${b.number})`.slice(0, 200),
        quantity: 1,
        unitPrice: pending,
        budgetItemId: item.id,
      })),
      notes: `Presupuesto N.º ${b.number}`,
    });
    return { saleId: sale.id, number: sale.number, total: sale.total };
  },
};
