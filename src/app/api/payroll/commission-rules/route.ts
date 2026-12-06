import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { listCommissionRules, saveCommissionRule } from "@/server/professional-payouts/PayrollService";
import { badRequest, payrollFail, ruleSchema } from "@/server/professional-payouts/payrollHttp";

export const dynamic = "force-dynamic";

/** GC03 · Reglas de comisión por profesional, prestación y convenio. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    const data = await listCommissionRules(session);
    return NextResponse.json({ ok: true, data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return payrollFail(error, "No se pudieron cargar las reglas de comisión.");
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const body = ruleSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Revisa la regla.");
    const item = await saveCommissionRule(session, body.data);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return payrollFail(error, "No se pudo guardar la regla.");
  }
}
