import { prisma } from "@/lib/prisma";
import { apiV1, ApiInputError, isoParam, page, pageParams } from "@/server/api/v1";
import { toApiAppointment, APPOINTMENT_SELECT } from "@/server/api/serializers";

export const dynamic = "force-dynamic";

const STATUSES = ["SCHEDULED", "CONFIRMED", "CANCELLED", "COMPLETED", "NO_SHOW"] as const;
const MAX_RANGE_DAYS = 93;

/** GET /api/v1/appointments?from&to&status&patientId&limit&cursor → citas de la sede (máximo 93 días por consulta). */
export const GET = apiV1("appointments:read", "GET /api/v1/appointments", async (ctx, url) => {
  const { limit, cursor } = pageParams(url);
  const from = isoParam(url, "from");
  const to = isoParam(url, "to");
  if (!from || !to) throw new ApiInputError("from y to son obligatorios.");
  if (to <= from) throw new ApiInputError("to debe ser posterior a from.");
  if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86_400_000) throw new ApiInputError(`El rango máximo es de ${MAX_RANGE_DAYS} días.`);
  const status = url.searchParams.get("status");
  if (status !== null && !STATUSES.includes(status as (typeof STATUSES)[number])) throw new ApiInputError(`status debe ser uno de ${STATUSES.join(", ")}.`);
  const patientId = url.searchParams.get("patientId");
  const rows = await prisma.appointment.findMany({
    where: {
      clinicId: ctx.clinicId,
      startAt: { gte: from, lt: to },
      ...(status ? { status: status as (typeof STATUSES)[number] } : {}),
      ...(patientId ? { patientId } : {}),
      ...(cursor ? { id: { gt: cursor } } : {}),
    },
    orderBy: { id: "asc" },
    take: limit + 1,
    select: APPOINTMENT_SELECT,
  });
  const p = page(rows, limit);
  return { body: { data: p.data.map(toApiAppointment), nextCursor: p.nextCursor }, count: p.data.length };
});
