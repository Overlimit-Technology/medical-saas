import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { PerfilesService } from "@/server/perfiles/PerfilesService";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";

/** POST /api/perfiles/duplicar/{id} -> copia el cargo con otro nombre (solo Administrador). */
export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const item = await PerfilesService.duplicate(session, params.id);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "No encontramos ese cargo.") return NextResponse.json({ ok: false, error: error.message }, { status: 404 });
    return apiError(error, "No se pudo duplicar el cargo.");
  }
}
