import { NextResponse } from "next/server";
import { BudgetError, BudgetService } from "@/server/budgets/BudgetService";

export const dynamic = "force-dynamic";

/** GC08 · Lo que la página del enlace muestra antes de verificar: sede, número y qué dato se pide. */
export async function GET(_req: Request, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  try {
    return NextResponse.json({ ok: true, ...(await BudgetService.publicInfo(params.token)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const status = error instanceof BudgetError ? error.status : 500;
    return NextResponse.json({ ok: false, error: error instanceof BudgetError ? error.message : "Este enlace no es válido." }, { status });
  }
}
