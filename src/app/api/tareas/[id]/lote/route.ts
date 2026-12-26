import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { TareasService } from "@/server/tareas/TareasService";
import { apiError } from "@/server/http/apiError";
import { sendBatchSchema } from "../../schemas";

const notFound = (error: unknown) => error instanceof Error && error.message === "Tarea no encontrada.";

/** GET /api/tareas/[id]/lote -> ítems de una tarea por lote. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "TAREAS");
    const data = await TareasService.batchItems(session, params.id);
    return NextResponse.json({ ok: true, data });
  } catch (error) {
    if (notFound(error)) return NextResponse.json({ ok: false, error: "Tarea no encontrada." }, { status: 404 });
    return apiError(error, "No se pudo cargar la lista.");
  }
}

/** POST /api/tareas/[id]/lote {itemId?} -> envía a uno o a todos los pendientes (con consentimiento). */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "TAREAS");
    const parsed = sendBatchSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const data = await TareasService.sendBatch(session, params.id, parsed.data.itemId ?? null);
    return NextResponse.json({ ok: true, data });
  } catch (error) {
    if (notFound(error)) return NextResponse.json({ ok: false, error: "Tarea no encontrada." }, { status: 404 });
    return apiError(error, "No se pudo enviar.");
  }
}
