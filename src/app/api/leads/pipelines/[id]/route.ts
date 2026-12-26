import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { apiError } from "@/server/http/apiError";
import { LeadsService } from "@/server/leads/LeadsService";

export const dynamic = "force-dynamic";

const updateSchema = z
  .object({
    name: z.string().trim().min(1, "Ponle un nombre al embudo.").max(60, "El nombre es muy largo (máximo 60 caracteres).").optional(),
    // Solo se puede marcar como principal (quitarlo es marcar otro).
    isDefault: z.literal(true).optional(),
    // Carpeta del selector (D-182); null la quita.
    folder: z.string().trim().max(40).nullable().optional(),
  })
  .refine((d) => d.name !== undefined || d.isDefault !== undefined || d.folder !== undefined, "No hay nada que cambiar.");

/** PATCH /api/leads/pipelines/:id -> renombrar o marcar como principal. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "LEADS", "edit");
    requireRole(session, ["ADMIN"], "LEADS");
    const parsed = updateSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    await LeadsService.updatePipeline(session.clinicId, params.id, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, "No se pudo actualizar el embudo.");
  }
}

/** DELETE /api/leads/pipelines/:id -> solo si está vacío y no es el principal. */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "LEADS", "delete");
    requireRole(session, ["ADMIN"], "LEADS");
    await LeadsService.deletePipeline(session.clinicId, params.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, "No se pudo eliminar el embudo.");
  }
}
