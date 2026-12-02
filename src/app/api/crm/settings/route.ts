import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";

const time = z.string().regex(/^\d{2}:\d{2}$/).nullable();
const schema = z.object({ quietStart: time.optional(), quietEnd: time.optional(), dailyDigest: z.boolean().optional() });

/** GET -> ajustes del CRM (D-185): horas de silencio y resumen diario. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const s = await prisma.clinicSettings.findUnique({ where: { clinicId: session.clinicId }, select: { crmQuietStart: true, crmQuietEnd: true, crmDailyDigest: true } });
    return NextResponse.json({ ok: true, item: { quietStart: s?.crmQuietStart ?? null, quietEnd: s?.crmQuietEnd ?? null, dailyDigest: s?.crmDailyDigest ?? false } });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los ajustes.");
  }
}

/** PUT -> guarda los ajustes (solo administración). */
export async function PUT(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    if (!(session.role === "ADMIN" || session.isSuperAdmin)) throw new Error("Acceso denegado.");
    const d = schema.parse(await req.json().catch(() => ({})));
    const data = {
      ...(d.quietStart !== undefined ? { crmQuietStart: d.quietStart } : {}),
      ...(d.quietEnd !== undefined ? { crmQuietEnd: d.quietEnd } : {}),
      ...(d.dailyDigest !== undefined ? { crmDailyDigest: d.dailyDigest } : {}),
    };
    await prisma.clinicSettings.upsert({ where: { clinicId: session.clinicId }, create: { clinicId: session.clinicId, ...data }, update: data });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, "No se pudieron guardar los ajustes.");
  }
}
