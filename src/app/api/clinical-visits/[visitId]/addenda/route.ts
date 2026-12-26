import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";
import { requireCareOfVisit } from "@/server/clinical/CareAccess";
import { ClinicalHistoryService, MAX_ADDENDUM_CHARS } from "@/server/clinical/ClinicalHistoryService";
import { historyFail } from "@/server/clinical/historyHttp";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ text: z.string().max(MAX_ADDENDUM_CHARS + 100) });

/** PA03 · Corrección a una atención firmada (solo profesionales de salud). */
export async function POST(req: Request, props: { params: Promise<{ visitId: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["DOCTOR"]);
    requireAction(session, "CLINICAL_VISITS", "edit");
    await requireClinicalUnlock(session);
    await requireCareOfVisit(session, params.visitId);
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Escribe la corrección." }, { status: 400 });
    const item = await ClinicalHistoryService.addAddendum({ clinicId: session.clinicId, visitId: params.visitId, authorId: session.userId, text: parsed.data.text });
    await ClinicalAccessService.log({ clinicId: session.clinicId, patientId: item.patientId, userId: session.userId, action: "EDIT", resource: "clinical_addendum", resourceId: params.visitId, req });
    return NextResponse.json({ ok: true, item: { id: item.id, createdAt: item.createdAt } }, { status: 201 });
  } catch (error) {
    return historyFail(error, "No se pudo guardar la corrección.");
  }
}
