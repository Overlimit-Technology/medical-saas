import { prisma } from "@/lib/prisma";
import { apiV1, isoParam, page, pageParams } from "@/server/api/v1";
import { toApiPatient, PATIENT_SELECT } from "@/server/api/serializers";

export const dynamic = "force-dynamic";

/** GET /api/v1/patients?limit&cursor&updatedSince → pacientes de la sede (solo datos administrativos). */
export const GET = apiV1("patients:read", "GET /api/v1/patients", async (ctx, url) => {
  const { limit, cursor } = pageParams(url);
  const updatedSince = isoParam(url, "updatedSince");
  const rows = await prisma.patient.findMany({
    where: { clinicId: ctx.clinicId, ...(updatedSince ? { updatedAt: { gte: updatedSince } } : {}), ...(cursor ? { id: { gt: cursor } } : {}) },
    orderBy: { id: "asc" },
    take: limit + 1,
    select: PATIENT_SELECT,
  });
  const p = page(rows, limit);
  return { body: { data: p.data.map(toApiPatient), nextCursor: p.nextCursor }, count: p.data.length };
});
