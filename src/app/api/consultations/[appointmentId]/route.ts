import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { ConsultationsService } from "@/server/consultations/ConsultationsService";
import { consultationDraftSchema } from "@/server/consultations/consultationSchemas";
import { canSeeClinical } from "@/lib/navigation";
import { logClinicalAccess } from "@/server/audit/clinicalAccess";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";
import { requireCareAccess } from "@/server/clinical/CareAccess";
import { clinicalError, logEditThrottled } from "@/server/clinical/clinicalRoute";

/** Un doctor solo entra a sus propias citas; el admin ve las de la sede. La secretaria no (datos clínicos). */
function scopeFor(session: { role: string; userId: string; clinicId: string }) {
  return {
    clinicId: session.clinicId,
    doctorId: session.role === "DOCTOR" ? session.userId : null,
  };
}

export async function GET(req: Request, props: { params: Promise<{ appointmentId: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    // Sesión 6: la consola trae antecedentes clínicos; solo quien puede ver datos clínicos (D-87).
    if (!canSeeClinical(session)) throw new Error("Acceso denegado.");
    await requireClinicalUnlock(session);

    await requireCareAccess(session, await ConsultationsService.patientIdOf({ ...scopeFor(session), appointmentId: params.appointmentId }));
    const item = await ConsultationsService.bootstrap({
      ...scopeFor(session),
      viewerId: session.userId,
      appointmentId: params.appointmentId,
    });
    await logClinicalAccess(session, "atencion", { appointment: params.appointmentId });

    await ClinicalAccessService.log({
      clinicId: session.clinicId,
      patientId: item.patient.id,
      userId: session.userId,
      action: "OPEN",
      resource: "consultation",
      resourceId: params.appointmentId,
      req,
    });

    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return clinicalError(error, "No se pudo cargar la consulta.");
  }
}

export async function PATCH(req: Request, props: { params: Promise<{ appointmentId: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["DOCTOR"]);
    await requireClinicalUnlock(session);

    const parsed = consultationDraftSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "No se pudo leer lo escrito. Recarga la página." }, { status: 400 });
    }

    const { baseVersion, ...draft } = parsed.data;
    const { patientId, savedAt, version } = await ConsultationsService.saveDraft({
      ...scopeFor(session),
      appointmentId: params.appointmentId,
      doctorId: session.userId,
      draft,
      baseVersion,
    });

    await logEditThrottled({
      clinicId: session.clinicId,
      patientId,
      userId: session.userId,
      resource: "consultation",
      resourceId: params.appointmentId,
      req,
    });

    return NextResponse.json({ ok: true, item: { savedAt, version } });
  } catch (error) {
    return clinicalError(error, "No se pudo guardar el avance.");
  }
}
