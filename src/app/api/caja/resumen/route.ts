import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { PagosService } from "@/server/caja/PagosService";

function parseDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date;
}

export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["SECRETARY", "ADMIN"]);

    const { searchParams } = new URL(req.url);
    const from = parseDate(searchParams.get("from"));
    const to = parseDate(searchParams.get("to"));

    if (!from || !to) {
      return NextResponse.json({ ok: false, error: "Rango diario invalido." }, { status: 400 });
    }

    const data = await PagosService.getDailyCashSummary(session.clinicId, from, to);
    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    return apiError(error, "No se pudo cargar la caja del dia.");
  }
}
