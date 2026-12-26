import { NextResponse } from "next/server";
import { z } from "zod";
import { BudgetError, BudgetService } from "@/server/budgets/BudgetService";

export const dynamic = "force-dynamic";

const schema = z.object({ answer: z.string().trim().min(1).max(40) });

/** GC08 · Verifica la identidad (fecha de nacimiento o RUT) y devuelve el presupuesto. */
export async function POST(req: Request, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  try {
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Escribe el dato que se pide." }, { status: 400 });
    return NextResponse.json({ ok: true, ...(await BudgetService.publicVerify(params.token, body.data.answer)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const status = error instanceof BudgetError ? error.status : 500;
    return NextResponse.json({ ok: false, error: error instanceof BudgetError ? error.message : "No se pudo verificar." }, { status });
  }
}
