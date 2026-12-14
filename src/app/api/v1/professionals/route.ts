import { prisma } from "@/lib/prisma";
import { apiV1 } from "@/server/api/v1";

export const dynamic = "force-dynamic";

/** GET /api/v1/professionals → profesionales activos de la sede (id y nombre). */
export const GET = apiV1("professionals:read", "GET /api/v1/professionals", async (ctx) => {
  const rows = await prisma.clinicMembership.findMany({
    where: { clinicId: ctx.clinicId, status: "ACTIVE", user: { role: "DOCTOR", isSuperAdmin: false } },
    select: { user: { select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } } },
    take: 500,
  });
  const data = rows
    .map(({ user: u }) => ({ id: u.id, name: `${u.profile?.firstName ?? ""} ${u.profile?.lastName ?? ""}`.trim() || u.email }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
  return { body: { data }, count: data.length };
});
