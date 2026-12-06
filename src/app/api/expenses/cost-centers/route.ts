import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { listCostCenters, saveCostCenter } from "@/server/expenses/ExpensesService";
import { badRequest, expenseFail, nameSchema } from "@/server/expenses/expensesHttp";

export const dynamic = "force-dynamic";

/** GC02 · GET: centros de costo (?todos=1 incluye los desactivados). */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const items = await listCostCenters(session, new URL(req.url).searchParams.get("todos") === "1");
    return NextResponse.json({ ok: true, items }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return expenseFail(error, "No se pudieron cargar los centros de costo.");
  }
}

/** GC02 · POST: crea un centro de costo. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const body = nameSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Revisa el nombre.");
    const item = await saveCostCenter(session, body.data);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return expenseFail(error, "No se pudo guardar el centro de costo.");
  }
}
