import { NextResponse } from "next/server";
import { z } from "zod";
import { BudgetError, BudgetService } from "@/server/budgets/BudgetService";
import { pdfInline } from "@/server/budgets/budgetsHttp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({ answer: z.string().trim().min(1).max(40) });

/** GC08 · PDF del presupuesto desde el enlace (pide otra vez el dato de identidad; va por POST para no dejarlo en la URL). */
export async function POST(req: Request, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  try {
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Escribe el dato que se pide." }, { status: 400 });
    const { buffer, name } = await BudgetService.publicFile(params.token, body.data.answer);
    return pdfInline(buffer, name);
  } catch (error) {
    const status = error instanceof BudgetError ? error.status : 500;
    return NextResponse.json({ ok: false, error: error instanceof BudgetError ? error.message : "No se pudo abrir el PDF." }, { status });
  }
}
