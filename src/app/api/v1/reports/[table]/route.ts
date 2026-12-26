import { addDaysToDateString, chileDateString } from "@/lib/chileTime";
import { buildCsv } from "@/lib/export/csv";
import { daysBetween } from "@/lib/reportes/panel";
import { isReportTable } from "@/lib/reportes/connect";
import { ApiInputError, CsvBody, apiV1 } from "@/server/api/v1";
import { reportTable } from "@/server/reportes/reportTables";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const MAX_DAYS = 731;

/** GET /api/v1/reports/{citas|ingresos|tratamientos|insumos|sedes}?from&to → CSV sin datos de pacientes (último año por omisión). */
export async function GET(req: Request, props: { params: Promise<{ table: string }> }) {
  const params = await props.params;
  return apiV1("reports:read", "GET /api/v1/reports", async (ctx, url) => {
    if (!isReportTable(params.table)) throw new ApiInputError("La tabla debe ser citas, ingresos, tratamientos, insumos o sedes.");
    const day = (name: string, fallback: string) => {
      const v = url.searchParams.get(name);
      if (v === null) return fallback;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T12:00:00Z`))) throw new ApiInputError(`${name} debe ser una fecha AAAA-MM-DD.`);
      return v;
    };
    const to = day("to", chileDateString(new Date()));
    const from = day("from", addDaysToDateString(to, -364));
    if (from > to) throw new ApiInputError("to debe ser igual o posterior a from.");
    if (daysBetween(from, to) > MAX_DAYS) throw new ApiInputError(`El rango máximo es de ${MAX_DAYS} días.`);
    const rows = await reportTable(ctx.clinicId, params.table, from, to);
    return { body: new CsvBody(buildCsv(rows, ",")), count: rows.length - 1 };
  })(req);
}
