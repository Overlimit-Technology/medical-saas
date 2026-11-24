import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/server/super-admin/guard";
import { getBillingBoard, syncChargesSafe, type BillingFilter } from "@/server/super-admin/gestion/billingService";
import { csvResponse } from "@/server/super-admin/gestion/csv";
import { gestionErrorResponse } from "@/server/super-admin/gestion/errors";
import { enumParam, intParam, textParam } from "@/server/super-admin/gestion/params";

export const dynamic = "force-dynamic";

const FILTROS: readonly BillingFilter[] = ["todos", "vencidos", "proximos", "pagados"];
const STATUS_LABELS = { PENDING: "Pendiente", PAID: "Pagado", OVERDUE: "Vencido", VOID: "Anulado" } as const;

// Tablero de cobranza (cobros de suscripcion de cada cliente). Sincroniza los cobros antes de leer.
export async function GET(req: Request) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  try {
    const sp = new URL(req.url).searchParams;
    const csv = sp.get("format") === "csv";
    const now = new Date();
    await syncChargesSafe(now);
    const board = await getBillingBoard(
      {
        filtro: enumParam(sp.get("filtro"), FILTROS, "todos"),
        q: textParam(sp.get("q")),
        page: csv ? 1 : intParam(sp.get("page"), 1, 1, 100_000),
        pageSize: csv ? 5000 : intParam(sp.get("pageSize"), 20, 10, 100),
      },
      now
    );
    if (csv) {
      return csvResponse(
        `cobranza-${now.toISOString().slice(0, 10)}.csv`,
        ["Cliente", "Periodo", "Plan", "Monto", "Pagado", "Vencimiento", "Estado", "Dias de atraso", "Fecha de pago", "Suspendido", "Recordatorios"],
        board.rows.map((r) => [
          r.clinicName,
          r.period,
          r.planName,
          r.amount,
          r.paidAmount,
          r.dueDate.slice(0, 10),
          STATUS_LABELS[r.status],
          r.daysOverdue,
          r.paidAt?.slice(0, 10) ?? null,
          r.clinicSuspended,
          r.reminderCount,
        ])
      );
    }
    return NextResponse.json({ ok: true, ...board });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudo cargar la cobranza.", "billing/charges GET");
  }
}
