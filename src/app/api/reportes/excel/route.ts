import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { getReportes, type Periodo } from "@/server/reportes/ReportesService";
import { reportesWorkbook } from "@/server/reportes/reportesExcel";
import { buildXlsx, XLSX_MIME } from "@/lib/export/xlsx";
import { apiError } from "@/server/http/apiError";
import { AuditService } from "@/server/audit/AuditService";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** GET /api/reportes/excel?periodo=semana|mes|trimestre → Reportes en Excel. Solo con permiso de Reportes. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "REPORTES");
    const q = new URL(req.url).searchParams.get("periodo");
    const periodo: Periodo = q === "semana" || q === "trimestre" ? q : "mes";
    const [data, clinic] = await Promise.all([
      getReportes(session.clinicId, periodo),
      prisma.clinic.findUnique({ where: { id: session.clinicId }, select: { name: true } }),
    ]);
    const bytes = buildXlsx(reportesWorkbook(data, clinic?.name ?? "Sede"));
    await AuditService.record(
      { clinicId: session.clinicId, actorId: session.userId, module: "datos", action: "export", summary: `Descargó Reportes en Excel (${data.current.from} a ${data.current.to})`, entityType: "Report", entityId: periodo },
      req,
    );
    return new Response(Buffer.from(bytes), {
      headers: {
        "Content-Type": XLSX_MIME,
        "Content-Disposition": `attachment; filename="reportes-${data.current.from}-a-${data.current.to}.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return apiError(error, "No se pudo armar el Excel de reportes.");
  }
}
