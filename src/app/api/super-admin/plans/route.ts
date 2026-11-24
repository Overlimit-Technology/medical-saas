import { NextResponse } from "next/server";
import { jsonError, requireSuperAdmin } from "@/server/super-admin/guard";
import { gestionErrorResponse, readJson, parseEs, firstIssueMessage } from "@/server/super-admin/gestion/errors";
import { createPlan, listPlans, planCreateSchema } from "@/server/super-admin/gestion/plans";

export const dynamic = "force-dynamic";

// Catalogo de planes del super admin. ?incluirInactivos=1 incluye los desactivados.
export async function GET(req: Request) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  try {
    const includeInactive = new URL(req.url).searchParams.get("incluirInactivos") === "1";
    return NextResponse.json({ ok: true, plans: await listPlans(includeInactive) });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudieron cargar los planes.", "plans GET");
  }
}

export async function POST(req: Request) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  const parsed = parseEs(planCreateSchema, await readJson(req));
  if (!parsed.success) return jsonError(firstIssueMessage(parsed.error), 400);
  try {
    const plan = await createPlan(parsed.data, g.actor);
    return NextResponse.json({ ok: true, plan }, { status: 201 });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudo crear el plan.", "plans POST");
  }
}
