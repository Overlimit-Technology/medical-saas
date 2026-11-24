import { NextResponse } from "next/server";
import { invalidateClinicAiPolicy } from "@/server/ai/usage";
import { jsonError, requireSuperAdmin } from "@/server/super-admin/guard";
import { gestionErrorResponse, readJson, parseEs, firstIssueMessage } from "@/server/super-admin/gestion/errors";
import { planUpdateSchema, updatePlan } from "@/server/super-admin/gestion/plans";

export const dynamic = "force-dynamic";

// Edita un plan (sin DELETE: para retirarlo se desactiva). No cambia el precio de los clientes existentes.
export async function PATCH(req: Request, context: { params: { planId: string } }) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  const parsed = parseEs(planUpdateSchema, await readJson(req));
  if (!parsed.success) return jsonError(firstIssueMessage(parsed.error), 400);
  try {
    const plan = await updatePlan(context.params.planId, parsed.data, g.actor);
    // La cuota de IA del plan pudo cambiar: que la proxima llamada la lea de nuevo.
    if (parsed.data.aiMonthlyTokenQuota !== undefined) invalidateClinicAiPolicy();
    return NextResponse.json({ ok: true, plan });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudo editar el plan.", "plans PATCH");
  }
}
