import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireFeature } from "@/server/plans/EntitlementsService";
import { AdverseEventError, AdverseEventsService } from "@/server/quality/AdverseEventsService";

export const dynamic = "force-dynamic";

const schema = z.object({
  status: z.enum(["EN_ANALISIS", "CERRADO"]).optional(),
  analysis: z.string().trim().max(6000).nullable().optional(),
  correctiveActions: z.string().trim().max(6000).nullable().optional(),
  patientInformed: z.boolean().optional(),
});

/** PATCH · GC06: Administración analiza, registra medidas y cierra (o reabre). */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    await requireFeature(session.clinicId, "adverse_events");
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Revisa los datos." }, { status: 400 });
    await AdverseEventsService.update({ clinicId: session.clinicId, userId: session.userId, role: session.role }, params.id, parsed.data, req);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof AdverseEventError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return apiError(error, "No se pudo actualizar el evento.");
  }
}
