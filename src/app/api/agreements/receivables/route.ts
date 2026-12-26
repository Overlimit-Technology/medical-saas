import { NextResponse } from "next/server";
import { addDaysToDateString, chileDateString, chileLocalToDate, readableDay } from "@/lib/chileTime";
import { RECEIVABLE_STATUSES, RECEIVABLE_STATUS_LABEL, type ReceivableStatus } from "@/lib/agreements/coverage";
import { AuditService } from "@/server/audit/AuditService";
import { requireClinicSession } from "@/server/auth/requireSession";
import { listReceivables } from "@/server/agreements/AgreementsService";
import { agreementFail } from "@/server/agreements/agreementsHttp";

export const dynamic = "force-dynamic";
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GC05 · GET /api/agreements/receivables?convenio=&estado=&desde=&hasta=[&formato=csv]
 * Atenciones con convenio, lo que cada entidad debe y su estado. Administración o quien ve Reportes.
 */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const q = new URL(req.url).searchParams;
    const hasta = DAY.test(q.get("hasta") ?? "") ? q.get("hasta")! : chileDateString(new Date());
    const desde = DAY.test(q.get("desde") ?? "") ? q.get("desde")! : addDaysToDateString(hasta, -89);
    if (desde > hasta) return NextResponse.json({ ok: false, error: "La fecha inicial no puede ser posterior a la final." }, { status: 400 });
    const estado = q.get("estado");
    const status = estado && (RECEIVABLE_STATUSES as readonly string[]).includes(estado) ? (estado as ReceivableStatus) : null;
    const data = await listReceivables(session, {
      agreementId: q.get("convenio") || null,
      status,
      from: chileLocalToDate(desde, "00:00"),
      to: chileLocalToDate(addDaysToDateString(hasta, 1), "00:00"),
    });
    if (q.get("formato") === "csv") {
      const esc = (v: string | number | null) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const dayOf = (iso: string | null) => (iso ? chileDateString(new Date(iso)) : "");
      const lines: Array<Array<string | number | null>> = [
        ["Convenios", `${desde} a ${hasta}`],
        [],
        ["Convenio", "Atenciones", "Por facturar", "Facturado", "Pagado"],
        ...data.byAgreement.map((g) => [g.name, g.count, g.pending, g.invoiced, g.paid]),
        [],
        [
          "Fecha",
          "Cobro N.º",
          "Convenio",
          "Paciente",
          "RUT",
          "N.º afiliado",
          "Prestaciones",
          "Total de la venta",
          "Parte del convenio",
          "Estado",
          "Factura",
          "Vence",
          "Pagado",
          "Fecha de pago",
        ],
        ...data.items.map((i) => [
          dayOf(i.createdAt),
          i.saleNumber,
          i.agreementName,
          i.patientName,
          i.patientRun,
          i.memberNumber,
          i.detail.map((d) => `${d.quantity} × ${d.description}`).join(" · "),
          i.saleTotal,
          i.amount,
          RECEIVABLE_STATUS_LABEL[i.status],
          i.invoiceRef,
          i.dueDate,
          i.paidAmount,
          dayOf(i.paidAt),
        ]),
      ];
      const csv = "\uFEFF" + lines.map((l) => l.map(esc).join(";")).join("\r\n");
      await AuditService.record(
        {
          clinicId: session.clinicId,
          actorId: session.userId,
          module: "datos",
          action: "export",
          security: true,
          entityType: "agreement_receivables",
          summary: `Exportó el reporte de convenios (${readableDay(desde)} a ${readableDay(hasta)})`,
        },
        req,
      );
      return new Response(csv, {
        headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="convenios-${desde}-a-${hasta}.csv"` },
      });
    }
    return NextResponse.json({ ok: true, data: { ...data, desde, hasta } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return agreementFail(error, "No se pudo generar el reporte de convenios.");
  }
}
