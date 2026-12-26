import { NextResponse } from "next/server";
import { EXPENSE_STATUSES, EXPENSE_STATUS_LABEL, EXPENSE_METHOD_LABEL, monthLabel, type ExpenseMethod, type ExpenseStatus } from "@/lib/expenses/summary";
import { addDaysToDateString, chileDateString, readableDay } from "@/lib/chileTime";
import { AuditService } from "@/server/audit/AuditService";
import { requireClinicSession } from "@/server/auth/requireSession";
import { createExpense, listExpenses } from "@/server/expenses/ExpensesService";
import { badRequest, expenseFail, expenseSchema } from "@/server/expenses/expensesHttp";

export const dynamic = "force-dynamic";
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GC02 · GET /api/expenses?desde=&hasta=&estado=&proveedor=&categoria=&centro=[&formato=csv]
 * Gastos del período con totales por mes y categoría. El CSV (Excel) trae el resumen mes × categoría y el detalle.
 */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const q = new URL(req.url).searchParams;
    const hasta = DAY.test(q.get("hasta") ?? "") ? q.get("hasta")! : chileDateString(new Date());
    const desde = DAY.test(q.get("desde") ?? "") ? q.get("desde")! : `${addDaysToDateString(hasta, -150).slice(0, 7)}-01`;
    if (desde > hasta) return NextResponse.json({ ok: false, error: "La fecha inicial no puede ser posterior a la final." }, { status: 400 });
    const estado = q.get("estado");
    const data = await listExpenses(session, {
      from: desde,
      to: hasta,
      status: estado && (EXPENSE_STATUSES as readonly string[]).includes(estado) ? (estado as ExpenseStatus) : null,
      supplierId: q.get("proveedor") || null,
      categoryId: q.get("categoria") || null,
      costCenterId: q.get("centro") || null,
    });
    if (q.get("formato") === "csv") {
      const esc = (v: string | number | null) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const { summary } = data;
      const cats = summary.categories.map((c) => c.name);
      const lines: Array<Array<string | number | null>> = [
        ["Gastos", `${desde} a ${hasta}`],
        [],
        ["Mes", ...cats, "Pagado", "Por pagar", "Total"],
        ...summary.months.map((m) => [monthLabel(m.month), ...cats.map((c) => summary.cells[m.month]?.[c] ?? 0), m.paid, m.pending, m.total]),
        ["Total", ...summary.categories.map((c) => c.total), summary.totals.paid, summary.totals.pending, summary.totals.total],
        [],
        [
          "Fecha",
          "Proveedor",
          "Descripción",
          "Categoría",
          "Centro de costo",
          "N.º documento",
          "Monto",
          "Vence",
          "Estado",
          "Pagado el",
          "Medio",
          "Desde la caja",
        ],
        ...data.items.map((i) => [
          i.date,
          i.supplierName,
          i.description,
          i.categoryName,
          i.costCenterName,
          i.documentRef,
          i.amount,
          i.dueDate,
          EXPENSE_STATUS_LABEL[i.status],
          i.paidDate,
          i.method ? (EXPENSE_METHOD_LABEL[i.method as ExpenseMethod] ?? i.method) : null,
          i.fromCash ? "Sí" : "No",
        ]),
      ];
      const csv = "\uFEFF" + lines.map((l) => l.map(esc).join(";")).join("\r\n");
      await AuditService.record(
        {
          clinicId: session.clinicId,
          actorId: session.userId,
          module: "datos",
          action: "export",
          security: true,
          entityType: "expenses",
          summary: `Exportó los gastos (${readableDay(desde)} a ${readableDay(hasta)})`,
        },
        req,
      );
      return new Response(csv, {
        headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="gastos-${desde}-a-${hasta}.csv"` },
      });
    }
    return NextResponse.json({ ok: true, data: { ...data, desde, hasta } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return expenseFail(error, "No se pudieron cargar los gastos.");
  }
}

/** GC02 · POST: registra un gasto (por pagar o ya pagado fuera de la caja). Administración. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const body = expenseSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Revisa el gasto.");
    const item = await createExpense(session, body.data);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return expenseFail(error, "No se pudo registrar el gasto.");
  }
}
