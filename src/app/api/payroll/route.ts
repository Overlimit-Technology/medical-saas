import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { getPayroll } from "@/server/professional-payouts/PayrollService";
import { monthSchema, payrollFail } from "@/server/professional-payouts/payrollHttp";

export const dynamic = "force-dynamic";

/** GC03 · GET /api/payroll?month=AAAA-MM: liquidación de cada profesional (comisiones, ajustes y estado). */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const month = monthSchema.safeParse(new URL(req.url).searchParams.get("month") ?? "");
    if (!month.success) return NextResponse.json({ ok: false, error: month.error.issues[0]?.message }, { status: 400 });
    const data = await getPayroll(session, month.data);
    return NextResponse.json({ ok: true, data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return payrollFail(error, "No se pudo calcular la liquidación.");
  }
}
