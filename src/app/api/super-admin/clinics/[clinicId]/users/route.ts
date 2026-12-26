import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { prisma } from "@/lib/prisma";
import { requireAuthSession } from "@/server/auth/requireSession";

export async function GET(_: Request, context: { params: Promise<{ clinicId: string }> }) {
  try {
    const session = await requireAuthSession();
    if (!session.isSuperAdmin) {
      return NextResponse.json({ ok: false, error: "Acceso denegado." }, { status: 403 });
    }

    const clinic = await prisma.clinic.findUnique({
      where: { id: (await context.params).clinicId },
      select: { id: true, name: true, city: true, isActive: true },
    });

    if (!clinic) {
      return NextResponse.json({ ok: false, error: "Sede no encontrada." }, { status: 404 });
    }

    const memberships = await prisma.clinicMembership.findMany({
      where: {
        clinicId: clinic.id,
        status: "ACTIVE",
      },
      orderBy: [
        { user: { status: "asc" } },
        { user: { profile: { firstName: "asc" } } },
        { user: { email: "asc" } },
      ],
      select: {
        id: true,
        user: {
          select: {
            id: true,
            email: true,
            role: true,
            status: true,
            isSuperAdmin: true,
            usesNewPlatform: true,
            profile: {
              select: {
                firstName: true,
                lastName: true,
              },
            },
          },
        },
      },
    });

    const items = memberships.map((membership) => ({
      membershipId: membership.id,
      id: membership.user.id,
      email: membership.user.email,
      role: membership.user.role,
      status: membership.user.status,
      isSuperAdmin: membership.user.isSuperAdmin,
      usesNewPlatform: membership.user.usesNewPlatform,
      firstName: membership.user.profile?.firstName ?? "",
      lastName: membership.user.profile?.lastName ?? "",
    }));

    return NextResponse.json({ ok: true, clinic, items });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los usuarios.");
  }
}
