import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { cashError } from "@/server/cash/http";
import { exportReconciliation } from "@/server/cash/ReconciliationService";
import { XLSX_MIME } from "@/lib/export/xlsx";

export const dynamic = "force-dynamic";

/** 3.4 · Reporte de conciliación en Excel (resumen por día y máquina, y detalle). */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const url = new URL(req.url);
    const from = url.searchParams.get("from") ?? "";
    const to = url.searchParams.get("to") ?? "";
    const bytes = await exportReconciliation(session, { from, to, machine: url.searchParams.get("machine") || null });
    return new NextResponse(Buffer.from(bytes), {
      headers: { "Content-Type": XLSX_MIME, "Content-Disposition": `attachment; filename="conciliacion-${from}-a-${to}.xlsx"`, "Cache-Control": "no-store" },
    });
  } catch (error) {
    return cashError(error, "No se pudo exportar.");
  }
}
