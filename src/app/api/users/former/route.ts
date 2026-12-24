import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { TeamService } from "@/server/team/TeamService";

/** Quienes ya no están en el equipo de esta sede. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);
    return NextResponse.json({ ok: true, items: await TeamService.former(session.clinicId) });
  } catch (error) {
    return apiError(error, "No se pudo cargar quiénes ya no están en el equipo.");
  }
}

/** Devolverle el acceso a alguien. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);
    const parsed = z.object({ userId: z.string().min(1) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Falta indicar a quién." }, { status: 400 });
    return NextResponse.json({ ok: true, ...(await TeamService.restore(parsed.data.userId, { clinicId: session.clinicId, actorId: session.userId })) });
  } catch (error) {
    return apiError(error, "No se pudo devolver el acceso.");
  }
}
