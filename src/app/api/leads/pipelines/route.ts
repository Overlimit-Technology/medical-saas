import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { apiError } from "@/server/http/apiError";
import { LeadsService } from "@/server/leads/LeadsService";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  name: z.string().trim().min(1, "Ponle un nombre al embudo.").max(60, "El nombre es muy largo (máximo 60 caracteres)."),
  // Copiar las etapas de otro embudo de la sede; sin esto nace con las etapas estándar.
  copyFromId: z.string().min(1).nullable().optional(),
});

/** GET /api/leads/pipelines -> embudos de la sede (crea el principal si falta). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    await LeadsService.ensureDefaultPipeline(session.clinicId);
    return NextResponse.json({ ok: true, items: await LeadsService.listPipelines(session.clinicId) });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los embudos.");
  }
}

/** POST /api/leads/pipelines -> nuevo embudo con sus etapas. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "LEADS", "create");
    requireRole(session, ["ADMIN"], "LEADS");
    const parsed = createSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    await LeadsService.ensureDefaultPipeline(session.clinicId);
    const created = await LeadsService.createPipeline(session.clinicId, parsed.data);
    return NextResponse.json({ ok: true, ...created }, { status: 201 });
  } catch (error) {
    return apiError(error, "No se pudo crear el embudo.");
  }
}
