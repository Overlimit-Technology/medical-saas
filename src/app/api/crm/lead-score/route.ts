import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { DEFAULT_SCORE_RULES, rulesSchema } from "@/lib/crm/leadScore";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";

/** GET -> reglas de puntuación de oportunidades de la sede (D-182). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN", "SECRETARY", "DOCTOR"], "LEADS");
    const s = await prisma.clinicSettings.findUnique({ where: { clinicId: session.clinicId }, select: { crmLeadScoreRules: true } });
    const parsed = rulesSchema.safeParse(s?.crmLeadScoreRules);
    return NextResponse.json({ ok: true, items: parsed.success && s?.crmLeadScoreRules ? parsed.data : DEFAULT_SCORE_RULES, custom: Boolean(s?.crmLeadScoreRules) });
  } catch (error) {
    return apiError(error, "No se pudieron cargar las reglas.");
  }
}

/** PUT { rules } -> guarda las reglas (solo administración). `rules: null` vuelve a las de siempre. */
export async function PUT(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    if (!(session.role === "ADMIN" || session.isSuperAdmin)) throw new Error("Acceso denegado.");
    const body = (await req.json().catch(() => ({}))) as { rules?: unknown };
    const rules = body.rules === null ? null : rulesSchema.parse(body.rules);
    await prisma.clinicSettings.upsert({
      where: { clinicId: session.clinicId },
      create: { clinicId: session.clinicId, crmLeadScoreRules: rules ?? undefined },
      update: { crmLeadScoreRules: rules === null ? Prisma.DbNull : rules },
    });
    return NextResponse.json({ ok: true, items: rules ?? DEFAULT_SCORE_RULES });
  } catch (error) {
    return apiError(error, "No se pudieron guardar las reglas.");
  }
}
