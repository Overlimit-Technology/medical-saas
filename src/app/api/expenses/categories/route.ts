import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { createCategory, listCategories } from "@/server/expenses/ExpensesService";
import { badRequest, expenseFail, nameSchema } from "@/server/expenses/expensesHttp";

export const dynamic = "force-dynamic";

/** GC02 · GET: categorías de gasto (las mismas de los egresos de caja). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    const items = await listCategories(session);
    return NextResponse.json({ ok: true, items }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return expenseFail(error, "No se pudieron cargar las categorías.");
  }
}

/** GC02 · POST: agrega una categoría. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const body = nameSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Revisa el nombre.");
    const item = await createCategory(session, body.data.name);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return expenseFail(error, "No se pudo guardar la categoría.");
  }
}
