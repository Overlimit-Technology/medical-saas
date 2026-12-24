import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { PerfilesService } from "@/server/perfiles/PerfilesService";
import { apiError } from "@/server/http/apiError";
import { assignSchema } from "../schemas";

/** POST /api/perfiles/asignar {userId, profileId|null} -> asigna o quita el perfil de una persona de la sede. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const parsed = assignSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    await PerfilesService.assign(session, parsed.data.userId, parsed.data.profileId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof Error && error.message === "No encontramos ese cargo.") return NextResponse.json({ ok: false, error: error.message }, { status: 404 });
    return apiError(error, "No se pudo asignar el perfil.");
  }
}
