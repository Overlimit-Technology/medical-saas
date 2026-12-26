import { NextResponse } from "next/server";
import { readableDay } from "@/lib/chileTime";
import { prisma } from "@/lib/prisma";
import { buildCsv } from "@/lib/export/csv";
import { buildXlsx, XLSX_MIME } from "@/lib/export/xlsx";
import { AuditService } from "@/server/audit/AuditService";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { imageBytes } from "@/server/documents/PatientDocumentsService";
import { apiError } from "@/server/http/apiError";
import { requireFeature } from "@/server/plans/EntitlementsService";
import { LIST_KINDS, filterText, getExport, getList, getPanel, type ListKind } from "@/server/reportes/PanelService";
import { panelPdf, panelSheets } from "@/server/reportes/panelExport";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/reportes/panel/exportar?formato=xlsx|pdf|csv&que=income&…filtros → lo que se está viendo, con los filtros puestos. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "REPORTES");
    await requireFeature(session.clinicId, "reports");
    const q = new URL(req.url).searchParams;
    const get = (k: string) => q.get(k);
    const format = q.get("formato");
    let body: Buffer;
    let type: string;
    let what: string;
    let range: { from: string; to: string };
    if (format === "csv") {
      const kind = q.get("que") as ListKind;
      if (!LIST_KINDS.includes(kind)) return NextResponse.json({ ok: false, error: "No conocemos esa lista." }, { status: 400 });
      const list = await getList(session, kind, get);
      const withAmount = list.amount !== null;
      const rows = [["Fecha", "Hora", "Nombre", "Detalle", ...(withAmount ? ["Monto"] : [])], ...list.rows.map((r) => [r.date, r.time ?? "", r.title, r.detail, ...(withAmount ? [r.amount] : [])])];
      body = Buffer.from(`\uFEFF${buildCsv(rows)}`, "utf8");
      type = "text/csv; charset=utf-8";
      what = `${list.label} en CSV`;
      range = list.filters;
    } else if (format === "pdf") {
      const [panel, clinic] = await Promise.all([
        getPanel(session, get),
        prisma.clinic.findUniqueOrThrow({ where: { id: session.clinicId }, select: { name: true, address: true, phone: true, email: true, logo: true, settings: { select: { logoBase64: true, brandColor: true } } } }),
      ]);
      const logo = await imageBytes(clinic.logo ?? clinic.settings?.logoBase64);
      body = panelPdf(panel, filterText(panel), { name: clinic.name, address: clinic.address, phone: clinic.phone, email: clinic.email, brandColor: clinic.settings?.brandColor, logo });
      type = "application/pdf";
      what = "Reportes en PDF";
      range = panel.filters;
    } else if (format === "xlsx") {
      const { panel, lists } = await getExport(session, get);
      body = Buffer.from(buildXlsx(panelSheets(panel, filterText(panel), lists)));
      type = XLSX_MIME;
      what = "Reportes en Excel";
      range = panel.filters;
    } else return NextResponse.json({ ok: false, error: "Elige Excel, CSV o PDF." }, { status: 400 });

    await AuditService.record(
      { clinicId: session.clinicId, actorId: session.userId, module: "datos", action: "export", summary: `Descargó ${what} (${readableDay(range.from)} a ${readableDay(range.to)})`, entityType: "Report", entityId: format },
      req,
    );
    return new Response(new Uint8Array(body), {
      headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="reportes-${range.from}-a-${range.to}.${format}"`, "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return apiError(error, "No se pudo armar el archivo.");
  }
}
