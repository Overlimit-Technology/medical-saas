import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/server/super-admin/guard";
import { getAiUsageBoard } from "@/server/super-admin/gestion/aiQuery";
import { csvResponse } from "@/server/super-admin/gestion/csv";
import { gestionErrorResponse } from "@/server/super-admin/gestion/errors";

export const dynamic = "force-dynamic";

const RULE_LABELS = { AVISAR: "Avisar", PAUSAR: "Pausar", COBRAR_EXCESO: "Cobrar exceso" } as const;

// Consumo de IA de la plataforma por cliente, funcion y dia. ?month=AAAA-MM, ?format=csv
export async function GET(req: Request) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  try {
    const sp = new URL(req.url).searchParams;
    const board = await getAiUsageBoard(sp.get("month"));
    if (sp.get("format") === "csv") {
      return csvResponse(
        `consumo-ia-${board.month}.csv`,
        ["Cliente", "Plan", "Tokens", "Cuota", "% cuota", "Costo estimado USD", "Funcion principal", "Regla", "Pausada", "Bloqueando"],
        board.byClient.map((c) => [
          c.name,
          c.plan,
          c.tokens,
          c.quota,
          c.pct,
          c.estimatedCostUsd,
          c.mainFeature,
          RULE_LABELS[c.rule],
          c.paused,
          c.blocking,
        ])
      );
    }
    return NextResponse.json({ ok: true, ...board });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudo cargar el consumo de IA.", "ai-usage GET");
  }
}
