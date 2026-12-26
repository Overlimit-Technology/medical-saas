import { NextResponse } from "next/server";
import { z } from "zod";
import { BudgetError, BudgetService } from "@/server/budgets/BudgetService";
import { respondSchema } from "@/server/budgets/budgetsHttp";
import { clientIp } from "@/server/consents/consentHttp";

export const dynamic = "force-dynamic";

const schema = respondSchema.extend({ answer: z.string().trim().min(1).max(40) });

/** GC08 · El paciente acepta (todo o por etapas) o rechaza desde el enlace. Queda la hora, su nombre y la IP. */
export async function POST(req: Request, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  try {
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Revisa tu respuesta." }, { status: 400 });
    const { answer, ...rest } = body.data;
    return NextResponse.json({ ok: true, ...(await BudgetService.publicRespond(params.token, { ...rest, answer, ip: clientIp(req) })) });
  } catch (error) {
    const status = error instanceof BudgetError ? error.status : 500;
    return NextResponse.json({ ok: false, error: error instanceof BudgetError ? error.message : "No se pudo guardar tu respuesta." }, { status });
  }
}
