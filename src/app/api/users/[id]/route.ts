import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { TeamService } from "@/server/team/TeamService";

/** Citas por venir a nombre de una persona, para avisar antes de sacarla del equipo. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);
    return NextResponse.json({ ok: true, upcoming: await TeamService.upcoming(session.clinicId, params.id) });
  } catch (error) {
    return apiError(error, "No se pudieron revisar sus citas.");
  }
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    // Eliminar personas exige rol Administrador (decisiones.md D-28); el permiso USERS no basta.
    requireRole(session.role, ["ADMIN"]);
    if (params.id === session.userId) return NextResponse.json({ ok: false, error: "No puedes quitarte a ti del equipo." }, { status: 409 });
    return NextResponse.json({ ok: true, ...(await TeamService.remove(params.id, { clinicId: session.clinicId, actorId: session.userId })) });
  } catch (error) {
    if (error instanceof Error && error.message === "Usuario no encontrado.") return NextResponse.json({ ok: false, error: error.message }, { status: 404 });
    return apiError(error, "No se pudo quitar a la persona del equipo.");
  }
}
