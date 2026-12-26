import { NextResponse } from "next/server";
import { z } from "zod";
import { BudgetService } from "@/server/budgets/BudgetService";
import { budgetFail, budgetSession } from "@/server/budgets/budgetsHttp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({ via: z.array(z.enum(["email", "whatsapp", "portal"])).max(3) });

/** GC08 · Envía el presupuesto (correo con el PDF, WhatsApp con el enlace y/o el portal). */
export async function POST(req: Request, props: { params: Promise<{ budgetId: string }> }) {
  const params = await props.params;
  try {
    const session = await budgetSession("edit");
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Elige cómo enviarlo." }, { status: 400 });
    return NextResponse.json({ ok: true, ...(await BudgetService.send(session, { id: params.budgetId, via: body.data.via })) });
  } catch (error) {
    return budgetFail(error, "No se pudo enviar el presupuesto.");
  }
}
