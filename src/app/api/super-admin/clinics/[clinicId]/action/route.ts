import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { clinicActionSchema, planClinicAction, type ClinicAction } from "@/server/super-admin/clinicActions";
import { jsonError, requireSuperAdmin } from "@/server/super-admin/guard";
import { recordSuperAdminAction } from "@/server/super-admin/gestion/audit";
import { effectiveBillingDay, projectedNextDueDate } from "@/server/super-admin/gestion/billingCalc";
import { formatChileDate, sendPlatformNotice, SUSPENSION_REASON_LABELS } from "@/server/super-admin/gestion/billingEmails";
import type { EmailDeliveryStatus } from "@/server/super-admin/gestion/dto";
import { parseEs } from "@/server/super-admin/gestion/errors";

export const dynamic = "force-dynamic";

const fmtDate = (d: Date | null | undefined) => (d ? formatChileDate(d) : "sin fecha");

function summaryFor(action: ClinicAction, name: string, data: { trialEndsAt?: Date | null; planName?: string | null; graceUntil?: Date | null }) {
  switch (action.action) {
    case "suspend":
      return `${name} fue suspendido (${SUSPENSION_REASON_LABELS[action.reason ?? "OTRO"]}).`;
    case "reactivate":
      return `${name} fue reactivado${data.graceUntil ? ` con acceso hasta el ${fmtDate(data.graceUntil)}` : ""}.`;
    case "mark_past_due":
      return `${name} se marcó con pago vencido.`;
    case "mark_paid":
      return `${name} se marcó al día.`;
    case "cancel":
      return `${name} fue cancelado.`;
    case "extend_trial":
      return `Se extendió la prueba de ${name} ${action.days} días (hasta el ${fmtDate(data.trialEndsAt)}).`;
    case "end_trial":
      return action.outcome === "convert" ? `${name} pasó de prueba a suscripción.` : `${name} terminó la prueba sin convertir.`;
    case "change_plan":
      return `${name} cambió al plan ${data.planName ?? "—"}.`;
  }
}

// Acciones reversibles sobre una sede: suspender, reactivar, extender/terminar prueba, marcar morosa/cancelada y
// cambiar de plan. No existe accion para borrar una sede. Todo queda en el registro de auditoria.
export async function POST(req: Request, context: { params: { clinicId: string } }) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;

  const body = await req.json().catch(() => null);
  const parsed = parseEs(clinicActionSchema, body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return jsonError(issue?.path.includes("note") ? issue.message : "Accion invalida.", 400);
  }
  const action = parsed.data;

  const clinic = await prisma.clinic.findUnique({
    where: { id: context.params.clinicId },
    select: {
      id: true,
      name: true,
      isActive: true,
      billingStatus: true,
      monthlyPrice: true,
      planId: true,
      planName: true,
      trialEndsAt: true,
      subscriptionStartedAt: true,
      billingDay: true,
      suspensionReason: true,
      graceUntil: true,
    },
  });
  if (!clinic) return jsonError("Sede no encontrada.", 404);

  const now = new Date();
  let planCtx = null;
  if (action.action === "change_plan") {
    const plan = await prisma.plan.findUnique({
      where: { id: action.planId },
      select: { id: true, name: true, monthlyPrice: true, isActive: true },
    });
    if (!plan) return jsonError("Plan no encontrado.", 404);
    planCtx = { ...plan, monthlyPrice: Number(plan.monthlyPrice) };
  }
  let nextChargeDueDate: Date | null = null;
  if (action.action === "reactivate" && action.until === "NEXT_CHARGE") {
    const next = await prisma.subscriptionCharge.findFirst({
      where: { clinicId: clinic.id, status: { in: ["PENDING", "OVERDUE"] }, dueDate: { gte: now } },
      orderBy: { dueDate: "asc" },
      select: { dueDate: true },
    });
    const last = next
      ? null
      : await prisma.subscriptionCharge.findFirst({ where: { clinicId: clinic.id }, orderBy: { period: "desc" }, select: { period: true } });
    nextChargeDueDate = next?.dueDate ?? projectedNextDueDate(effectiveBillingDay(clinic), now, last?.period ?? null);
  }

  const plan = planClinicAction(
    { ...clinic, monthlyPrice: clinic.monthlyPrice === null ? null : Number(clinic.monthlyPrice) },
    action,
    now,
    { plan: planCtx, nextChargeDueDate }
  );
  if (!plan.ok) return jsonError(plan.error, 409);

  const before = {
    isActive: clinic.isActive,
    billingStatus: clinic.billingStatus,
    planId: clinic.planId,
    planName: clinic.planName,
    monthlyPrice: clinic.monthlyPrice === null ? null : Number(clinic.monthlyPrice),
    trialEndsAt: clinic.trialEndsAt,
    suspensionReason: clinic.suspensionReason,
    graceUntil: clinic.graceUntil,
  };

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.clinic.update({
      where: { id: clinic.id },
      data: plan.data,
      select: {
        id: true,
        isActive: true,
        billingStatus: true,
        trialEndsAt: true,
        canceledAt: true,
        subscriptionStartedAt: true,
        planId: true,
        planName: true,
        monthlyPrice: true,
        graceUntil: true,
        suspendedAt: true,
        suspensionReason: true,
        suspensionNote: true,
      },
    });
    await recordSuperAdminAction(tx, {
      actor: g.actor,
      clinicId: clinic.id,
      action: plan.action,
      summary: summaryFor(action, clinic.name, row),
      before,
      after: {
        isActive: row.isActive,
        billingStatus: row.billingStatus,
        planId: row.planId,
        planName: row.planName,
        monthlyPrice: row.monthlyPrice === null ? null : Number(row.monthlyPrice),
        trialEndsAt: row.trialEndsAt,
        suspensionReason: row.suspensionReason,
        graceUntil: row.graceUntil,
        action,
      },
      note: action.note ?? null,
    });
    return row;
  });

  // Aviso de suspension al administrador (con MAIL_DRY_RUN=1 queda simulado).
  let notice: EmailDeliveryStatus | undefined;
  if (action.action === "suspend" && action.notifyAdmin) {
    const outcome = await sendPlatformNotice({
      clinicId: clinic.id,
      variant: "suspension",
      details: [{ label: "Motivo", value: SUSPENSION_REASON_LABELS[action.reason ?? "OTRO"] }],
      note: action.note ?? null,
    });
    notice = outcome.status;
  }

  return NextResponse.json({
    ok: true,
    clinic: {
      id: updated.id,
      isActive: updated.isActive,
      billingStatus: updated.billingStatus,
      trialEndsAt: updated.trialEndsAt?.toISOString() ?? null,
      canceledAt: updated.canceledAt?.toISOString() ?? null,
      subscriptionStartedAt: updated.subscriptionStartedAt?.toISOString() ?? null,
      planId: updated.planId,
      planName: updated.planName,
      monthlyPrice: updated.monthlyPrice === null ? null : Number(updated.monthlyPrice),
      graceUntil: updated.graceUntil?.toISOString() ?? null,
      suspendedAt: updated.suspendedAt?.toISOString() ?? null,
      suspensionReason: updated.suspensionReason,
      suspensionNote: updated.suspensionNote,
    },
    ...(notice ? { notice } : {}),
  });
}
