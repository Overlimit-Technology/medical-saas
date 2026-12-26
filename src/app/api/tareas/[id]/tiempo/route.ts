import { NextResponse } from "next/server";
import { TareasService } from "@/server/tareas/TareasService";
import { fail, invalid, taskSession } from "../../guard";
import { timerSchema } from "../../schemas";

/** POST /api/tareas/[id]/tiempo -> inicia o detiene el cronómetro de la tarea (uno por persona). */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await taskSession();
    const parsed = timerSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return invalid(parsed.error);
    const item = await TareasService.timer(session, params.id, parsed.data.action);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return fail(error, "No se pudo usar el cronómetro.");
  }
}
