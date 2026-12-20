import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { chileDateString } from "@/lib/chileTime";
import { requireSuperAdmin, jsonError } from "@/server/super-admin/guard";
import { recordSuperAdminActionNow } from "@/server/super-admin/audit";
import { BillingError, generateCharges, recordPayment, runDunning, unlockIfClear } from "@/server/billing/SubscriptionBillingService";
import { notifyClinicAdmins } from "@/server/notifications/adminNotice";

export const dynamic = "force-dynamic";

const clp = (n: number) => "$" + Math.round(n).toLocaleString("es-CL");

/** 3.5 · Cobranza del super-admin: cobros, pagos manuales, morosidad, precio de entrada y auditoría. */
export async function GET(req: Request) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const clinicId = url.searchParams.get("clinic");
  const where = {
    ...(status && ["PENDING", "PAID", "OVERDUE", "VOID"].includes(status) ? { status: status as "PENDING" | "PAID" | "OVERDUE" | "VOID" } : {}),
    ...(clinicId ? { clinicId } : {}),
  };
  const [charges, settings, audit, clinics, totals] = await Promise.all([
    prisma.subscriptionCharge.findMany({
      where,
      orderBy: { dueDate: "desc" },
      take: 200,
      include: { clinic: { select: { id: true, name: true, billingReadOnlyAt: true, cardLast4: true, billingMethod: true } }, payments: { select: { id: true, amount: true, paidAt: true, method: true, reference: true, recordedByEmail: true } } },
    }),
    prisma.billingSettings.findUnique({ where: { id: "default" } }),
    prisma.superAdminAuditLog.findMany({ where: clinicId ? { clinicId } : {}, orderBy: { createdAt: "desc" }, take: 50, include: { clinic: { select: { name: true } } } }),
    prisma.clinic.findMany({ where: { isActive: true }, select: { id: true, name: true, billingDay: true, billingMethod: true, billingStatus: true, billingReadOnlyAt: true }, orderBy: { name: "asc" } }),
    prisma.subscriptionCharge.groupBy({ by: ["status"], _sum: { amount: true }, _count: true }),
  ]);
  return NextResponse.json({
    ok: true,
    entryPriceClp: settings ? settings.entryPriceClp : 990,
    totals: totals.map((t) => ({ status: t.status, count: t._count, amount: Number(t._sum.amount ?? 0) })),
    clinics,
    charges: charges.map((c) => ({
      id: c.id,
      clinic: c.clinic,
      period: c.period,
      kind: c.kind,
      planName: c.planName,
      amount: Number(c.amount),
      net: c.netClp,
      iva: c.ivaClp,
      lines: c.lines,
      dueDay: chileDateString(c.dueDate),
      status: c.status,
      reminderCount: c.reminderCount,
      lastError: c.lastError,
      paidAt: c.paidAt,
      payments: c.payments.map((p) => ({ ...p, amount: Number(p.amount) })),
    })),
    audit: audit.map((a) => ({ id: a.id, createdAt: a.createdAt, actorEmail: a.actorEmail, clinic: a.clinic?.name ?? null, action: a.action, summary: a.summary, note: a.note })),
  });
}

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("generate") }),
  z.object({ action: z.literal("dunning") }),
  z.object({
    action: z.literal("payment"),
    chargeId: z.string().min(1),
    amount: z.number().int().positive().max(100_000_000),
    paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    method: z.enum(["TRANSFER", "CARD", "CASH", "OTHER"]),
    reference: z.string().max(120).optional().nullable(),
    note: z.string().max(500).optional().nullable(),
  }),
  z.object({ action: z.literal("void"), chargeId: z.string().min(1), reason: z.string().trim().min(3).max(300) }),
  z.object({ action: z.literal("remind"), chargeId: z.string().min(1) }),
  z.object({ action: z.literal("entry-price"), entryPriceClp: z.number().int().min(0).max(1_000_000).nullable() }),
  z.object({ action: z.literal("clinic-billing"), clinicId: z.string().min(1), billingDay: z.number().int().min(1).max(28).nullable(), billingMethod: z.enum(["TRANSFER", "CARD", "CASH", "OTHER"]).nullable() }),
]);

export async function POST(req: Request) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError("Revisa los datos.");
  const actor = { userId: g.actor.userId, email: g.actor.email };
  const body = parsed.data;
  try {
    if (body.action === "generate") return NextResponse.json({ ok: true, result: await generateCharges(new Date(), actor) });
    if (body.action === "dunning") return NextResponse.json({ ok: true, result: await runDunning() });
    if (body.action === "payment") {
      const charge = await prisma.subscriptionCharge.findUnique({ where: { id: body.chargeId }, select: { clinicId: true } });
      if (!charge) return jsonError("El cobro no existe.", 404);
      const paidAt = new Date(`${body.paidAt}T15:00:00Z`);
      const p = await recordPayment({ clinicId: charge.clinicId, chargeId: body.chargeId, amount: body.amount, paidAt, method: body.method, reference: body.reference, note: body.note, source: "MANUAL", actor });
      return NextResponse.json({ ok: true, paymentId: p.id });
    }
    if (body.action === "void") {
      const c = await prisma.subscriptionCharge.findUnique({ where: { id: body.chargeId }, select: { clinicId: true, status: true, period: true } });
      if (!c) return jsonError("El cobro no existe.", 404);
      if (c.status === "PAID") return jsonError("Un cobro pagado no se anula.", 409);
      await prisma.subscriptionCharge.update({ where: { id: body.chargeId }, data: { status: "VOID", voidedAt: new Date(), voidReason: body.reason } });
      await recordSuperAdminActionNow({ actor, clinicId: c.clinicId, action: "CHARGE_VOID", summary: `Cobro ${c.period} anulado.`, note: body.reason });
      await unlockIfClear(c.clinicId, actor);
      return NextResponse.json({ ok: true });
    }
    if (body.action === "remind") {
      const c = await prisma.subscriptionCharge.findUnique({ where: { id: body.chargeId }, select: { clinicId: true, status: true, period: true, amount: true } });
      if (!c || (c.status !== "PENDING" && c.status !== "OVERDUE")) return jsonError("Ese cobro no está pendiente.", 409);
      await notifyClinicAdmins({ clinicId: c.clinicId, title: "Tienes un cobro pendiente de Zensya", message: `El cobro ${c.period} por ${clp(Number(c.amount))} está pendiente. Puedes pagarlo desde Configuración › Plan.`, dedupeKey: `sub-remind-manual-${body.chargeId}-${Date.now()}`, href: "/configuracion/plan" });
      await prisma.subscriptionCharge.update({ where: { id: body.chargeId }, data: { lastReminderAt: new Date() } });
      await recordSuperAdminActionNow({ actor, clinicId: c.clinicId, action: "CHARGE_REMIND", summary: `Recordatorio manual del cobro ${c.period}.` });
      return NextResponse.json({ ok: true });
    }
    if (body.action === "entry-price") {
      const before = await prisma.billingSettings.findUnique({ where: { id: "default" } });
      await prisma.billingSettings.upsert({ where: { id: "default" }, create: { id: "default", entryPriceClp: body.entryPriceClp, updatedByEmail: actor.email }, update: { entryPriceClp: body.entryPriceClp, updatedByEmail: actor.email } });
      await recordSuperAdminActionNow({ actor, clinicId: null, action: "BILLING_SETTINGS_UPDATE", summary: body.entryPriceClp === null ? "Sin precio de entrada para clínicas nuevas." : `Primer mes de clínicas nuevas: ${clp(body.entryPriceClp)} + IVA.`, before: { entryPriceClp: before?.entryPriceClp ?? 990 }, after: { entryPriceClp: body.entryPriceClp } });
      return NextResponse.json({ ok: true });
    }
    const before = await prisma.clinic.findUnique({ where: { id: body.clinicId }, select: { billingDay: true, billingMethod: true } });
    if (!before) return jsonError("Sede no encontrada.", 404);
    await prisma.clinic.update({ where: { id: body.clinicId }, data: { billingDay: body.billingDay, billingMethod: body.billingMethod } });
    await recordSuperAdminActionNow({ actor, clinicId: body.clinicId, action: "CLINIC_BILLING_UPDATE", summary: `Día de cobro ${body.billingDay ?? "según alta"}, forma de pago ${body.billingMethod ?? "sin definir"}.`, before, after: { billingDay: body.billingDay, billingMethod: body.billingMethod } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof BillingError) return jsonError(e.message, e.status);
    return jsonError("No se pudo completar la acción.", 500);
  }
}
