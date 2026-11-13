import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireClinicSession } from "@/server/auth/requireSession";
import { PerfilesService } from "@/server/perfiles/PerfilesService";
import { apiError } from "@/server/http/apiError";
import { profileSchema } from "./schemas";

export const dynamic = "force-dynamic";

/** GET /api/perfiles -> perfiles de la sede y el equipo para asignar (solo Administrador). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, data: await PerfilesService.list(session) });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los perfiles.");
  }
}

/** POST /api/perfiles -> crea un perfil (cargo) en la sede. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const parsed = profileSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    const item = await PerfilesService.create(session, { ...parsed.data, answers: (parsed.data.answers ?? null) as Prisma.InputJsonValue | null });
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return apiError(error, "No se pudo crear el perfil.");
  }
}
