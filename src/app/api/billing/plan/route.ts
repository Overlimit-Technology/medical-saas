import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { AuditService } from "@/server/audit/AuditService";
import { changePlan } from "@/server/billing/SubscriptionBillingService";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** 3.5 · Cambiar de plan: subir rige de inmediato con cobro proporcional; bajar, desde el próximo cobro. Solo ADMIN. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const parsed = z.object({ planKey: z.string().min(2).max(20) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Elige un plan." }, { status: 400 });
    const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true } });
    const result = await changePlan({ clinicId: session.clinicId, to: parsed.data.planKey, actor: { userId: session.userId, email: user?.email ?? "clinica" } });
    await AuditService.record({ clinicId: session.clinicId, actorId: session.userId, module: "configuracion", action: "plan_change", summary: result.message, entityType: "subscription" }, req);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return apiError(error, "No se pudo cambiar el plan.");
  }
}
