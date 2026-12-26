import { NextResponse } from "next/server";
import { TareasService } from "@/server/tareas/TareasService";
import { fail, taskSession } from "../../guard";

/** DELETE /api/tareas/plantillas/[plantilla] -> borra una plantilla de la sede (no las de Zensya). */
export async function DELETE(_req: Request, props: { params: Promise<{ plantilla: string }> }) {
  const params = await props.params;
  try {
    const session = await taskSession();
    await TareasService.deleteTemplate(session, params.plantilla);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return fail(error, "No se pudo borrar la plantilla.");
  }
}
