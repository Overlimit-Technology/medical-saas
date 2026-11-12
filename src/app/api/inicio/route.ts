import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireClinicSession } from "@/server/auth/requireSession";
import { getInicio } from "@/server/inicio/InicioService";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";

/** GET /api/inicio -> datos del Inicio según el rol (sede activa). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    const profile = await prisma.userProfile.findUnique({ where: { userId: session.userId }, select: { firstName: true } });
    const data = await getInicio(session, profile?.firstName ?? "");
    return NextResponse.json({ ok: true, data });
  } catch (error) {
    return apiError(error, "No se pudo cargar el inicio.");
  }
}
