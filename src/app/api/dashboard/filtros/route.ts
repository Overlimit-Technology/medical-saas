import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireClinicSession } from "@/server/auth/requireSession";
import { requireDashboard, scopeOf } from "@/server/dashboard/scope";
import { mapErrorToHttpStatus } from "@/server/fhir/r4/response";

export const dynamic = "force-dynamic";

const full = (p?: { firstName: string; lastName: string } | null) => (p ? `${p.firstName} ${p.lastName}`.trim() : "");

/**
 * Opciones para los filtros de un widget: las sedes de la persona y, de la sede elegida (?sede=),
 * sus profesionales y las etapas de sus embudos.
 */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireDashboard(session, scopeOf(req));
    const memberships = await prisma.clinicMembership.findMany({
      where: { userId: session.userId, status: "ACTIVE", clinic: { isActive: true } },
      select: { clinic: { select: { id: true, name: true } } },
      orderBy: { clinic: { name: "asc" } },
    });
    const sedes = memberships.map((m) => m.clinic);
    const wanted = new URL(req.url).searchParams.get("sede");
    const clinicId = wanted && sedes.some((s) => s.id === wanted) ? wanted : session.clinicId;
    const [doctors, stages] = await Promise.all([
      prisma.clinicMembership.findMany({
        where: { clinicId, status: "ACTIVE", user: { role: "DOCTOR", status: "ACTIVE" } },
        select: { user: { select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } } },
      }),
      prisma.leadColumn.findMany({
        where: { clinicId },
        orderBy: [{ pipeline: { position: "asc" } }, { position: "asc" }],
        select: { id: true, name: true, pipeline: { select: { name: true } } },
      }),
    ]);
    const several = new Set(stages.map((s) => s.pipeline?.name ?? "")).size > 1;
    return NextResponse.json({
      ok: true,
      data: {
        // La sede actual es «Esta sede» en el selector: no se repite.
        sedes: sedes.filter((x) => x.id !== session.clinicId),
        clinicId,
        doctors: doctors.map((d) => ({ id: d.user.id, name: full(d.user.profile) || d.user.email })).sort((a, b) => a.name.localeCompare(b.name, "es")),
        stages: stages.map((s) => ({ id: s.id, name: several && s.pipeline ? `${s.pipeline.name} · ${s.name}` : s.name })),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudieron cargar los filtros.";
    return NextResponse.json({ ok: false, error: message }, { status: mapErrorToHttpStatus(message) });
  }
}
