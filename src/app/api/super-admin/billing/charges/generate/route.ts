import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireSuperAdmin } from "@/server/super-admin/guard";
import { assertGenerablePeriod, syncCharges } from "@/server/super-admin/gestion/billingService";
import { gestionErrorResponse, readJson, parseEs } from "@/server/super-admin/gestion/errors";

export const dynamic = "force-dynamic";

const schema = z.object({ period: z.string().trim().optional() }).strict();

// "Generar cobros del mes": idempotente (llamarlo dos veces no crea duplicados). Sin periodo: actual + siguiente.
export async function POST(req: Request) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  const parsed = parseEs(schema, (await readJson(req)) ?? {});
  if (!parsed.success) return jsonError("Datos invalidos.", 400);
  try {
    const now = new Date();
    if (parsed.data.period) assertGenerablePeriod(parsed.data.period, now);
    const result = await syncCharges(now, { actor: g.actor, period: parsed.data.period });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudieron generar los cobros.", "billing/charges/generate POST");
  }
}
