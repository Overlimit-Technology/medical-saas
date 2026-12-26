import { NextResponse } from "next/server";
import { TareasService } from "@/server/tareas/TareasService";
import { fail, invalid, taskSession } from "../../../guard";
import { subtaskPatchSchema } from "../../../schemas";

/** PATCH /api/tareas/[id]/subtareas/[itemId] -> marcar o renombrar un paso. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string; itemId: string }> }) {
  const params = await props.params;
  try {
    const session = await taskSession();
    const parsed = subtaskPatchSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return invalid(parsed.error);
    await TareasService.updateSubtask(session, params.id, params.itemId, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return fail(error, "No se pudo cambiar la subtarea.");
  }
}

/** DELETE /api/tareas/[id]/subtareas/[itemId] */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string; itemId: string }> }) {
  const params = await props.params;
  try {
    const session = await taskSession();
    await TareasService.removeSubtask(session, params.id, params.itemId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return fail(error, "No se pudo quitar la subtarea.");
  }
}
