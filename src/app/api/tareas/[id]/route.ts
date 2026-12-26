import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { TareasService } from "@/server/tareas/TareasService";
import { apiError } from "@/server/http/apiError";
import { updateTaskSchema } from "../schemas";

const notFound = (error: unknown) => error instanceof Error && error.message === "Tarea no encontrada.";

/** PATCH /api/tareas/[id] -> editar, reprogramar, asignar, completar o deshacer. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "TAREAS");
    const parsed = updateTaskSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    const item = await TareasService.update(session, params.id, parsed.data);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    if (notFound(error)) return NextResponse.json({ ok: false, error: "Tarea no encontrada." }, { status: 404 });
    return apiError(error, "No se pudo actualizar la tarea.");
  }
}

/** DELETE /api/tareas/[id] -> borra una tarea manual (las automáticas se cierran solas). */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "TAREAS");
    await TareasService.remove(session, params.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (notFound(error)) return NextResponse.json({ ok: false, error: "Tarea no encontrada." }, { status: 404 });
    return apiError(error, "No se pudo borrar la tarea.");
  }
}
