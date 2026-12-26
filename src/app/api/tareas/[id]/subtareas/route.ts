import { NextResponse } from "next/server";
import { TareasService } from "@/server/tareas/TareasService";
import { fail, invalid, taskSession } from "../../guard";
import { subtaskSchema } from "../../schemas";

/** POST /api/tareas/[id]/subtareas -> agrega un paso a la tarea. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await taskSession();
    const parsed = subtaskSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return invalid(parsed.error);
    const item = await TareasService.addSubtask(session, params.id, parsed.data.label);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return fail(error, "No se pudo agregar la subtarea.");
  }
}
