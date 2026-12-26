import { NextResponse } from "next/server";
import { TareasService } from "@/server/tareas/TareasService";
import { fail, invalid, taskSession } from "../../../guard";
import { applyTemplateSchema } from "../../../schemas";

/** POST /api/tareas/plantillas/[plantilla]/aplicar -> crea sus tareas desde una fecha, para alguien. */
export async function POST(req: Request, props: { params: Promise<{ plantilla: string }> }) {
  const params = await props.params;
  try {
    const session = await taskSession();
    const parsed = applyTemplateSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return invalid(parsed.error);
    const items = await TareasService.applyTemplate(session, params.plantilla, parsed.data);
    return NextResponse.json({ ok: true, items }, { status: 201 });
  } catch (error) {
    return fail(error, "No se pudo aplicar la plantilla.");
  }
}
