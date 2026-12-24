import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { DoctorsService } from "@/server/doctors/DoctorsService";
import { prisma } from "@/lib/prisma";

const doctorUpdateSchema = z.object({
  firstName: z.string().min(1).optional(),
  lastName: z.string().min(1).optional(),
  phone: z.string().optional().nullable(),
  rut: z.string().min(1).optional(),
  specialty: z.string().optional().nullable(),
  professionId: z.string().min(1).optional().nullable(),
  professionName: z.string().trim().max(60).optional().nullable(),
  clinicIds: z.array(z.string()).optional(),
});

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    if (session.role === "DOCTOR" && session.userId !== params.id) {
      return NextResponse.json({ ok: false, error: "No tienes acceso a esta información." }, { status: 403 });
    }

    const item = await prisma.user.findFirst({
      // Cualquier persona del equipo de la sede (profesional, secretaria o admin): la ficha
      // de /equipo/[id] muestra a todos, no solo a los profesionales.
      where: {
        id: params.id,
        clinicMemberships: {
          some: { clinicId: session.clinicId, status: "ACTIVE" },
        },
      },
      include: { profile: true, doctorProfile: { include: { profession: { select: { id: true, name: true } } } } },
    });

    if (!item) {
      return NextResponse.json({ ok: false, error: "No encontramos a esa persona." }, { status: 404 });
    }

    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los datos.");
  }
}

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);

    const body = await req.json();
    const parsed = doctorUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Revisa los datos: hay uno que no es válido." }, { status: 400 });
    }

    const item = await DoctorsService.update(params.id, session.clinicId, parsed.data, session.userId);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return apiError(error, "No se pudieron guardar los datos.");
  }
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);

    const result = await DoctorsService.remove(params.id, session.clinicId);
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    return apiError(error, "No se pudo quitar a esa persona.");
  }
}
