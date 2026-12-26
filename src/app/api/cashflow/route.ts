import { NextResponse } from "next/server";
import { addDaysToDateString, chileDateString, readableDay } from "@/lib/chileTime";
import { FLOW_SOURCE_LABEL, signOf, type Granularity } from "@/lib/cashflow/flow";
import { monthLabel } from "@/lib/expenses/summary";
import { AuditService } from "@/server/audit/AuditService";
import { requireClinicSession } from "@/server/auth/requireSession";
import { CashFlowError, getCashFlow, getProjection } from "@/server/cashflow/CashFlowService";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * OP04 · GET /api/cashflow?desde=&hasta=&agrupar=dia|mes[&formato=csv]
 * Flujo del período (ingresos, egresos, saldo, tendencia y por categoría) y la proyección de los próximos 30 días.
 * El CSV (Excel) trae el flujo por período, los totales por origen y categoría y la proyección día a día.
 */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const q = new URL(req.url).searchParams;
    const granularity: Granularity = q.get("agrupar") === "mes" ? "month" : "day";
    const hasta = DAY.test(q.get("hasta") ?? "") ? q.get("hasta")! : chileDateString(new Date());
    const desde = DAY.test(q.get("desde") ?? "")
      ? q.get("desde")!
      : granularity === "month"
        ? `${addDaysToDateString(hasta, -330).slice(0, 7)}-01`
        : addDaysToDateString(hasta, -29);
    const [flow, projection] = await Promise.all([getCashFlow(session, { from: desde, to: hasta, granularity }), getProjection(session)]);

    if (q.get("formato") === "csv") {
      const esc = (v: string | number | null) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const label = (k: string) => (granularity === "month" ? monthLabel(k) : k);
      const lines: Array<Array<string | number | null>> = [
        ["Entradas y salidas", `${desde} a ${hasta}`],
        [],
        [granularity === "month" ? "Mes" : "Día", "Entró", "Salió", "Quedó", "Acumulado"],
        ...flow.buckets.map((b) => [label(b.key), b.income, b.outflow, b.net, b.cumulative]),
        ["Total", flow.totals.income, flow.totals.outflow, flow.totals.net, flow.totals.net],
        [],
        ["Origen", "Monto"],
        ...flow.bySource.map((x) => [FLOW_SOURCE_LABEL[x.source], signOf(x.source) === "−" ? -x.total : x.total]),
        [],
        ["Cómo entró", "Monto"],
        ...flow.incomeByMethod.map((x) => [x.name, x.total]),
        [],
        ["En qué se gastó", "Monto"],
        ...flow.outflowByCategory.map((x) => [x.name, x.total]),
        [],
        ["Proyección", `${projection.from} a ${projection.to}`, `Asistencia ${Math.round(projection.attendance.rate * 100)} %`],
        ["Día", "Citas (× asistencia)", "Por cobrar a convenios", "Por pagar", "Neto", "Acumulado"],
        ...projection.days.map((d) => [d.date, d.appointments, d.receivables, d.payables, d.net, d.cumulative]),
        ["Total", projection.totals.appointments, projection.totals.receivables, projection.totals.payables, projection.totals.net, projection.totals.closing],
        ...projection.notices.map((n) => ["Nota", n]),
      ];
      const csv = "﻿" + lines.map((l) => l.map(esc).join(";")).join("\r\n");
      await AuditService.record(
        {
          clinicId: session.clinicId,
          actorId: session.userId,
          module: "datos",
          action: "export",
          security: true,
          entityType: "cashflow",
          summary: `Exportó el flujo de caja (${readableDay(desde)} a ${readableDay(hasta)})`,
        },
        req,
      );
      return new Response(csv, {
        headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="flujo-de-caja-${desde}-a-${hasta}.csv"` },
      });
    }
    return NextResponse.json({ ok: true, data: { flow, projection, desde, hasta, granularity } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof CashFlowError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return apiError(error, "No se pudo cargar el flujo de caja.");
  }
}
