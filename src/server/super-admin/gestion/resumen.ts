import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getPlatformAiSettings } from "@/server/ai/usage";
import { getBillingMetrics } from "../billingMetrics";
import { buildAiQuotaDto, usageByClinic } from "./aiQuery";
import { daysOverdue, periodOf, periodStart, shiftPeriod } from "./billingCalc";
import { statusFilterWhere, trialDaysLeft } from "./clientStatus";
import type { ResumenDto } from "./dto";

// Resumen del panel de gestion: indicadores reales, alertas y "requiere accion".

const DAY_MS = 86_400_000;
const num = (v: Prisma.Decimal | number | null | undefined) => (v === null || v === undefined ? 0 : Number(v));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export async function getResumen(now = new Date()): Promise<ResumenDto> {
  const month = periodOf(now);
  const monthStart = periodStart(month);
  const monthEnd = periodStart(shiftPeriod(month, 1));
  const in7 = new Date(now.getTime() + 7 * DAY_MS);

  const [activo, prueba, vencido, suspendido, newPaying, churned, metrics, overdue, settings, usage, clinics] = await Promise.all([
    prisma.clinic.count({ where: statusFilterWhere("activo") }),
    prisma.clinic.count({ where: statusFilterWhere("prueba") }),
    prisma.clinic.count({ where: statusFilterWhere("vencido") }),
    prisma.clinic.count({ where: statusFilterWhere("suspendido") }),
    prisma.clinic.count({ where: { subscriptionStartedAt: { gte: monthStart, lt: monthEnd } } }),
    prisma.clinic.count({ where: { canceledAt: { gte: monthStart, lt: monthEnd } } }),
    getBillingMetrics(now),
    prisma.subscriptionCharge.findMany({
      where: { status: "OVERDUE" },
      orderBy: { dueDate: "asc" },
      select: { id: true, clinicId: true, amount: true, dueDate: true, clinic: { select: { name: true } } },
    }),
    getPlatformAiSettings(),
    usageByClinic(monthStart, monthEnd),
    prisma.clinic.findMany({
      select: {
        id: true,
        name: true,
        isActive: true,
        billingStatus: true,
        trialEndsAt: true,
        suspensionReason: true,
        graceUntil: true,
        aiTokenQuotaOverride: true,
        aiQuotaRule: true,
        aiPaused: true,
        plan: { select: { maxUsers: true, aiMonthlyTokenQuota: true } },
        _count: { select: { memberships: { where: { status: "ACTIVE", user: { status: "ACTIVE", isSuperAdmin: false } } } } },
      },
    }),
  ]);

  // Monto vencido descontando pagos parciales.
  const paid = overdue.length
    ? await prisma.subscriptionPayment.groupBy({
        by: ["chargeId"],
        where: { chargeId: { in: overdue.map((c) => c.id) } },
        _sum: { amount: true },
      })
    : [];
  const paidMap = new Map(paid.map((p) => [p.chargeId as string, num(p._sum.amount)]));
  const remaining = (c: (typeof overdue)[number]) => Math.max(0, num(c.amount) - (paidMap.get(c.id) ?? 0));
  const vencidoMonto = overdue.reduce((s, c) => s + remaining(c), 0);
  const vencidoClientes = new Set(overdue.map((c) => c.clinicId)).size;

  const requiresAction: ResumenDto["requiresAction"] = [];
  const seenOverdue = new Set<string>();
  for (const c of overdue) {
    if (seenOverdue.has(c.clinicId)) continue;
    seenOverdue.add(c.clinicId);
    const days = daysOverdue(c.dueDate, now) ?? 0;
    requiresAction.push({
      clinicId: c.clinicId,
      name: c.clinic.name,
      reason: "PAGO_VENCIDO",
      text: `Pago vencido hace ${plural(days, "día", "días")}.`,
      cta: "REGISTRAR_PAGO",
      chargeId: c.id,
    });
  }

  let trialsThisWeek = 0;
  let aiOverWarn = 0;
  const aiRows: ResumenDto["ai"]["top"] = [];
  for (const c of clinics) {
    if (c.isActive && c.billingStatus === "TRIAL") {
      const left = trialDaysLeft(c.trialEndsAt, now);
      if (left !== null && left <= 0) {
        requiresAction.push({ clinicId: c.id, name: c.name, reason: "PRUEBA_VENCIDA", text: "La prueba gratuita ya terminó.", cta: "VER_CLIENTE" });
      } else if (left !== null && c.trialEndsAt && c.trialEndsAt <= in7) {
        trialsThisWeek += 1;
        requiresAction.push({
          clinicId: c.id,
          name: c.name,
          reason: "PRUEBA_TERMINA",
          text: `La prueba termina en ${plural(left, "día", "días")}.`,
          cta: "VER_CLIENTE",
        });
      }
    }
    if (!c.isActive && c.suspensionReason === "FALTA_PAGO") {
      requiresAction.push({ clinicId: c.id, name: c.name, reason: "SUSPENDIDO_IMPAGO", text: "Suspendido por falta de pago.", cta: "REACTIVAR" });
    }
    if (c.isActive && c.graceUntil && c.graceUntil < now && c.billingStatus === "PAST_DUE") {
      requiresAction.push({ clinicId: c.id, name: c.name, reason: "GRACIA_VENCIDA", text: "Terminó el plazo de gracia y sigue con pago vencido.", cta: "VER_CLIENTE" });
    }
    const maxUsers = c.plan?.maxUsers ?? null;
    if (maxUsers !== null && c._count.memberships > maxUsers) {
      requiresAction.push({
        clinicId: c.id,
        name: c.name,
        reason: "USUARIOS_SOBRE_PLAN",
        text: `Tiene ${c._count.memberships} usuarios activos y su plan permite ${maxUsers}.`,
        cta: "VER_CLIENTE",
      });
    }
    const used = usage.get(c.id)?.tokens ?? 0;
    const quota = buildAiQuotaDto(c, used, null, settings, month);
    if (quota.pct !== null && quota.pct >= settings.warnThresholdPct) {
      aiOverWarn += 1;
      requiresAction.push({
        clinicId: c.id,
        name: c.name,
        reason: "IA_CUOTA",
        text: `Usó el ${quota.pct.toLocaleString("es-CL")} % de su cuota de IA del mes.`,
        cta: "AJUSTAR_CUOTA",
      });
    }
    if (used > 0) aiRows.push({ clinicId: c.id, name: c.name, tokens: used, pct: quota.pct });
  }

  const totalTokens = Array.from(usage.values()).reduce((s, u) => s + u.tokens, 0);
  const costs = Array.from(usage.values()).map((u) => u.cost).filter((c): c is number => c !== null);
  const estimatedCostUsd = costs.length ? Math.round(costs.reduce((s, c) => s + c, 0) * 1_000_000) / 1_000_000 : null;

  const series = metrics.months.map((m) => ({ month: m.month, mrr: m.mrr }));
  const prevMrr = series.length >= 2 ? series[series.length - 2].mrr : null;
  const mrrDeltaPct = prevMrr && prevMrr > 0 ? Math.round(((metrics.mrr - prevMrr) / prevMrr) * 1000) / 10 : null;

  const alerts: ResumenDto["alerts"] = [];
  if (vencidoClientes > 0) {
    alerts.push({
      key: "vencidos",
      count: vencidoClientes,
      text: `${plural(vencidoClientes, "cliente tiene", "clientes tienen")} pagos vencidos.`,
      href: "/super-admin/cobranza?filtro=vencidos",
    });
  }
  if (trialsThisWeek > 0) {
    alerts.push({
      key: "pruebas",
      count: trialsThisWeek,
      text: `${plural(trialsThisWeek, "prueba termina", "pruebas terminan")} esta semana.`,
      href: "/super-admin/clientes?estado=prueba",
    });
  }
  if (aiOverWarn > 0) {
    alerts.push({
      key: "ia",
      count: aiOverWarn,
      text: `${plural(aiOverWarn, "cliente está", "clientes están")} cerca o sobre su cuota de IA.`,
      href: "/super-admin/consumo-ia",
    });
  }

  return {
    alerts,
    kpis: {
      activos: activo,
      activosDelta: newPaying - churned,
      enPrueba: prueba,
      pruebasEstaSemana: trialsThisWeek,
      mrr: metrics.mrr,
      mrrDeltaPct,
      vencidoMonto,
      vencidoClientes,
    },
    mrrSeries: series,
    states: { activo, prueba, vencido, suspendido },
    requiresAction,
    ai: {
      tokens: totalTokens,
      estimatedCostUsd,
      top: aiRows.sort((a, b) => b.tokens - a.tokens).slice(0, 5),
    },
  };
}
