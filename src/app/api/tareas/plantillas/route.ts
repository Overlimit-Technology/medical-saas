import { NextResponse } from "next/server";
import { TareasService, type TemplateItem } from "@/server/tareas/TareasService";
import { fail, invalid, taskSession } from "../guard";
import { templateSchema } from "../schemas";

export const dynamic = "force-dynamic";

/** GET /api/tareas/plantillas -> las de Zensya y las de la sede. */
export async function GET() {
  try {
    const session = await taskSession();
    return NextResponse.json({ ok: true, items: await TareasService.templates(session) });
  } catch (error) {
    return fail(error, "No se pudieron cargar las plantillas.");
  }
}

/** POST /api/tareas/plantillas -> guarda un conjunto de tareas para aplicarlo de una vez. */
export async function POST(req: Request) {
  try {
    const session = await taskSession();
    const parsed = templateSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return invalid(parsed.error);
    const id = await TareasService.createTemplate(session, { ...parsed.data, items: parsed.data.items as TemplateItem[] });
    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch (error) {
    return fail(error, "No se pudo guardar la plantilla.");
  }
}
