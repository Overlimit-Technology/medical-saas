import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { TareasService } from "@/server/tareas/TareasService";
import { apiError } from "@/server/http/apiError";
import { createBatchSchema } from "../schemas";

/** POST /api/tareas/lote -> crea una tarea por lote ("Enviar presupuesto · 0/20"). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "TAREAS");
    const parsed = createBatchSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    const item = await TareasService.createBatch(session, parsed.data);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return apiError(error, "No se pudo crear la tarea por lote.");
  }
}
