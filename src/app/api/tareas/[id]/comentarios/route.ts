import { NextResponse } from "next/server";
import { TareasService } from "@/server/tareas/TareasService";
import { fail, invalid, taskSession } from "../../guard";
import { commentSchema } from "../../schemas";

/** POST /api/tareas/[id]/comentarios -> comenta; las @menciones avisan por la campana. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await taskSession();
    const parsed = commentSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return invalid(parsed.error);
    const item = await TareasService.addComment(session, params.id, parsed.data.body, parsed.data.mentions);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return fail(error, "No se pudo guardar el comentario.");
  }
}
