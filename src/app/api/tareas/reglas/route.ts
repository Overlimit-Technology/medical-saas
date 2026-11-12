import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { TareasService } from "@/server/tareas/TareasService";
import { apiError } from "@/server/http/apiError";
import { setRuleSchema } from "../schemas";

export const dynamic = "force-dynamic";

/** GET /api/tareas/reglas -> reglas automáticas de la sede (solo Administrador). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    if (session.role !== "ADMIN" && session.isSuperAdmin !== true) throw new Error("Acceso denegado.");
    return NextResponse.json({ ok: true, items: await TareasService.rules(session) });
  } catch (error) {
    return apiError(error, "No se pudieron cargar las reglas.");
  }
}

/** PUT /api/tareas/reglas {ruleKey, enabled} -> enciende o apaga una regla (solo Administrador). */
export async function PUT(req: Request) {
  try {
    const session = await requireClinicSession();
    const parsed = setRuleSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    return NextResponse.json({ ok: true, items: await TareasService.setRule(session, parsed.data.ruleKey, parsed.data.enabled) });
  } catch (error) {
    return apiError(error, "No se pudo cambiar la regla.");
  }
}
