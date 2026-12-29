import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { DoctorsService } from "@/server/doctors/DoctorsService";
import { readOwnHours } from "@/lib/clinic/ownHours";
import { VideoCallService } from "@/server/video/VideoCallService";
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
  // Cuándo atiende en esta sede (null = igual que la clínica) y cuánto duran sus citas.
  weeklyHours: z.unknown().optional(),
  visitMinutes: z.number().int().min(5).max(480).nullable().optional(),
  // PA08: su enlace fijo de videollamada en esta sede.
  videoLink: z.string().max(600).nullable().optional(),
});

export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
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

export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);

    const body = await req.json();
    const parsed = doctorUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Revisa los datos: hay uno que no es válido." }, { status: 400 });
    }

    const { weeklyHours, visitMinutes, videoLink, ...data } = parsed.data;
    let outside: { count: number; first: string } | null = null;
    if (weeklyHours !== undefined || visitMinutes !== undefined) {
      const hours = readOwnHours(weeklyHours);
      if (weeklyHours && !hours) return NextResponse.json({ ok: false, error: "Deja al menos un día con hora de inicio y de término." }, { status: 400 });
      outside = await DoctorsService.setSchedule(params.id, session.clinicId, { hours: weeklyHours === undefined ? undefined : hours, minutes: visitMinutes }, session.userId);
    }
    const video = videoLink === undefined ? null : await VideoCallService.setRoom(session.clinicId, params.id, videoLink, session.userId);
    const item = await DoctorsService.update(params.id, session.clinicId, data, session.userId);
    return NextResponse.json({ ok: true, item, outside, ...(video ? { videoLink: video.link, moved: video.moved } : {}) });
  } catch (error) {
    return apiError(error, "No se pudieron guardar los datos.");
  }
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);

    const result = await DoctorsService.remove(params.id, session.clinicId);
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    return apiError(error, "No se pudo quitar a esa persona.");
  }
}
