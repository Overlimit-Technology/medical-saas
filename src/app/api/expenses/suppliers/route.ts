import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { listSuppliers, saveSupplier } from "@/server/expenses/ExpensesService";
import { badRequest, expenseFail, supplierSchema } from "@/server/expenses/expensesHttp";

export const dynamic = "force-dynamic";

/** GC02 · GET: proveedores (?todos=1 incluye los desactivados), con lo que se les debe. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const items = await listSuppliers(session, new URL(req.url).searchParams.get("todos") === "1");
    return NextResponse.json({ ok: true, items }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return expenseFail(error, "No se pudieron cargar los proveedores.");
  }
}

/** GC02 · POST: crea un proveedor. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const body = supplierSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Revisa el proveedor.");
    const item = await saveSupplier(session, body.data);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return expenseFail(error, "No se pudo guardar el proveedor.");
  }
}
