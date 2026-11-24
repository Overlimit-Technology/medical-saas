import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/server/super-admin/guard";
import { syncChargesSafe } from "@/server/super-admin/gestion/billingService";
import { searchClients } from "@/server/super-admin/gestion/clientsQuery";
import { csvResponse } from "@/server/super-admin/gestion/csv";
import { gestionErrorResponse } from "@/server/super-admin/gestion/errors";
import { enumParam, intParam, textParam } from "@/server/super-admin/gestion/params";

export const dynamic = "force-dynamic";

const ESTADOS = ["todos", "activo", "prueba", "vencido", "suspendido"] as const;

const CSV_HEADERS = [
  "Cliente",
  "Ciudad",
  "RUT",
  "Estado",
  "Nota",
  "Plan",
  "Precio mensual",
  "Usuarios activos",
  "Max. usuarios",
  "Proximo cobro",
  "Monto proximo cobro",
  "Tokens IA del mes",
  "Cuota IA",
  "% cuota",
];

// Listado de clientes con busqueda (nombre, RUT, ciudad), filtro por estado y paginacion. ?format=csv exporta todo.
export async function GET(req: Request) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  try {
    const sp = new URL(req.url).searchParams;
    const csv = sp.get("format") === "csv";
    const params = {
      q: textParam(sp.get("q")),
      estado: enumParam(sp.get("estado"), ESTADOS, "todos"),
      page: csv ? 1 : intParam(sp.get("page"), 1, 1, 100_000),
      pageSize: csv ? 5000 : intParam(sp.get("pageSize"), 20, 10, 100),
    };
    const now = new Date();
    await syncChargesSafe(now);
    const list = await searchClients(params, now);
    if (csv) {
      return csvResponse(
        `clientes-${now.toISOString().slice(0, 10)}.csv`,
        CSV_HEADERS,
        list.items.map((c) => [
          c.name,
          c.city,
          c.taxId,
          c.statusLabel,
          c.statusNote,
          c.plan.name,
          c.monthlyPrice,
          c.users.active,
          c.users.max,
          c.nextCharge?.dueDate.slice(0, 10) ?? null,
          c.nextCharge?.amount ?? null,
          c.ai.usedTokens,
          c.ai.quota,
          c.ai.pct,
        ])
      );
    }
    return NextResponse.json({ ok: true, ...list });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudieron cargar los clientes.", "clinics/search GET");
  }
}
