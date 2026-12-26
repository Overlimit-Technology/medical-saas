import { NextResponse } from "next/server";
import { TareasService } from "@/server/tareas/TareasService";
import { fail, taskSession } from "../../guard";

export const dynamic = "force-dynamic";

/** GET /api/tareas/[id]/detalle -> la tarea con sus subtareas y comentarios (para el panel). */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await taskSession();
    return NextResponse.json({ ok: true, ...(await TareasService.detail(session, params.id)) });
  } catch (error) {
    return fail(error, "No se pudo abrir la tarea.");
  }
}
