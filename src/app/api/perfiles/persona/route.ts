import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { PerfilesService } from "@/server/perfiles/PerfilesService";
import { apiError } from "@/server/http/apiError";
import { personAccessSchema } from "../schemas";

export const dynamic = "force-dynamic";

/** POST /api/perfiles/persona {userId, permissions, actions} -> ajusta los permisos de una persona sin cambiar su cargo. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const parsed = personAccessSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    await PerfilesService.setPersonAccess(session, parsed.data.userId, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, "No se pudieron guardar los permisos.");
  }
}
