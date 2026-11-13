import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { TareasService } from "@/server/tareas/TareasService";
import { apiError } from "@/server/http/apiError";
import { createTaskSchema } from "./schemas";

export const dynamic = "force-dynamic";

/** GET /api/tareas -> tareas visibles de la sede (abiertas + hechas en 14 días), equipo para asignar y permisos. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "TAREAS");
    // ?actualizar=1: recalcula las reglas al tiro (con una pausa mínima de 3 s).
    const refresh = new URL(req.url).searchParams.get("actualizar") === "1";
    const data = await TareasService.list(session, { refresh });
    return NextResponse.json({ ok: true, data });
  } catch (error) {
    return apiError(error, "No se pudieron cargar las tareas.");
  }
}

/** POST /api/tareas -> crea una tarea manual (acepta `text` en lenguaje natural). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "TAREAS");
    const parsed = createTaskSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    const item = await TareasService.create(session, parsed.data);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return apiError(error, "No se pudo crear la tarea.");
  }
}
