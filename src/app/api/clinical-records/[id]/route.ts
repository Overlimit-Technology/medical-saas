import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { logClinicalAccess } from "@/server/audit/clinicalAccess";
import { prisma } from "@/lib/prisma";
import { canSeeClinical } from "@/lib/navigation";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { requireCareAccess } from "@/server/clinical/CareAccess";
import { ClinicalRecordsService } from "@/server/clinical-records/ClinicalRecordsService";

const updateSchema = z.object({
  values: z.array(
    z.object({
      fieldId: z.string().min(1),
      value: z.string(),
    })
  ),
});

/** Pide el PIN y atender a la persona de esa ficha. */
async function openRecord(session: Awaited<ReturnType<typeof requireClinicSession>>, id: string) {
  const record = await prisma.clinicalRecord.findFirst({ where: { id, clinicId: session.clinicId }, select: { patientId: true } });
  if (!record) throw new Error("Ficha clínica no encontrada.");
  await requireClinicalUnlock(session);
  await requireCareAccess(session, record.patientId);
}

export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    if (!canSeeClinical(session)) throw new Error("Acceso denegado.");
    await openRecord(session, params.id);

    const item = await ClinicalRecordsService.getById(session, params.id);
    await logClinicalAccess(session, "ficha", { record: params.id });
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return clinicalError(error, "No se pudo cargar la ficha.");
  }
}

export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "CLINICAL_VISITS", "edit");
    requireRole(session.role, ["DOCTOR"]);

    const body = await req.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    }

    await openRecord(session, params.id);
    const item = await ClinicalRecordsService.update(params.id, session.clinicId, session.userId, parsed.data);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return clinicalError(error, "No se pudo guardar la ficha.");
  }
}
