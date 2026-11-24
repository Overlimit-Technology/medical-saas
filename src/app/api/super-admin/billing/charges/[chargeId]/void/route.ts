import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireSuperAdmin } from "@/server/super-admin/guard";
import { voidCharge } from "@/server/super-admin/gestion/billingService";
import { gestionErrorResponse, readJson, parseEs, firstIssueMessage } from "@/server/super-admin/gestion/errors";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    reason: z.string().trim().min(3, "Escribe el motivo (minimo 3 caracteres).").max(300, "El motivo admite hasta 300 caracteres."),
  })
  .strict();

// Anula un cobro pendiente o vencido sin pagos, con motivo. Recalcula el estado de pago vencido de la sede.
export async function POST(req: Request, context: { params: { chargeId: string } }) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  const parsed = parseEs(schema, await readJson(req));
  if (!parsed.success) return jsonError(firstIssueMessage(parsed.error), 400);
  try {
    const charge = await voidCharge(context.params.chargeId, parsed.data.reason, g.actor);
    return NextResponse.json({ ok: true, charge });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudo anular el cobro.", "billing/charges/[id]/void POST");
  }
}
