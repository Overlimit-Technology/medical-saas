import { NextResponse } from "next/server";
import { AuditService } from "@/server/audit/AuditService";
import { chileLocalToDate, addDaysToDateString, chileDateString, readableDay } from "@/lib/chileTime";
import { requireClinicSession } from "@/server/auth/requireSession";
import { METHOD_LABEL, cashReport, type Method } from "@/server/cash/CashService";
import { cashError } from "@/server/cash/http";

export const dynamic = "force-dynamic";
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** GET /api/caja/reporte?desde=AAAA-MM-DD&hasta=AAAA-MM-DD[&formato=csv] -> ventas, medios, profesionales y comparación con el período anterior. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const q = new URL(req.url).searchParams;
    const today = chileDateString(new Date());
    const hasta = DAY.test(q.get("hasta") ?? "") ? q.get("hasta")! : today;
    const desde = DAY.test(q.get("desde") ?? "") ? q.get("desde")! : addDaysToDateString(hasta, -29);
    if (desde > hasta) return NextResponse.json({ ok: false, error: "La fecha inicial no puede ser posterior a la final." }, { status: 400 });
    const data = await cashReport(session, chileLocalToDate(desde, "00:00"), chileLocalToDate(addDaysToDateString(hasta, 1), "00:00"));
    if (q.get("formato") === "csv") {
      const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
      const lines = [
        ["Reporte de caja", `${desde} a ${hasta}`],
        [],
        ["Cobrado", data.totals.collected], ["Vendido", data.totals.sold], ["Descuentos", data.totals.discounts], ["Ticket promedio", data.totals.ticket], ["Cobros", data.totals.sales], ["Anulaciones", data.totals.voids], ["Devuelto", data.totals.refunded],
        [], ["Día", "Cobrado"], ...data.byDay.map((r) => [r.key, r.value]),
        [], ["Medio de pago", "Monto"], ...data.byMethod.map((r) => [METHOD_LABEL[r.key as Method] ?? r.key, r.value]),
        [], ["Profesional", "Vendido"], ...data.byDoctor.map((r) => [r.key, r.value]),
        [], ["Profesional", "Comisión"], ...data.commissions.map((r) => [r.key, r.value]),
        [], ["Prestación", "Vendido"], ...data.topItems.map((r) => [r.key, r.value]),
      ];
      const csv = "﻿" + lines.map((l) => l.map(esc).join(";")).join("\r\n");
      await AuditService.record({ clinicId: session.clinicId, actorId: session.userId, module: "datos", action: "export", security: true, entityType: "cash_report", summary: `Exportó el reporte de caja (${readableDay(desde)} a ${readableDay(hasta)})` }, req);
      return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="caja-${desde}-a-${hasta}.csv"` } });
    }
    return NextResponse.json({ ok: true, data: { ...data, desde, hasta } });
  } catch (error) {
    return cashError(error, "No se pudo generar el reporte.");
  }
}
