import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { ConsultationsService } from "@/server/consultations/ConsultationsService";
import { consultationDraftSchema } from "@/server/consultations/consultationSchemas";
import { canSeeClinical } from "@/lib/navigation";
import { logClinicalAccess } from "@/server/audit/clinicalAccess";

/** Un doctor solo entra a sus propias citas; el admin ve las de la sede. La secretaria no (datos clínicos). */
function scopeFor(session: { role: string; userId: string; clinicId: string }) {
  return {
    clinicId: session.clinicId,
    doctorId: session.role === "DOCTOR" ? session.userId : null,
  };
}

export async function GET(
  _req: Request,
  { params }: { params: { appointmentId: string } }
) {
  try {
    const session = await requireClinicSession();
    // Sesión 6: la consola trae antecedentes clínicos; solo quien puede ver datos clínicos (D-87).
    if (!canSeeClinical(session)) throw new Error("Acceso denegado.");

    const item = await ConsultationsService.bootstrap({
      ...scopeFor(session),
      appointmentId: params.appointmentId,
    });
    await logClinicalAccess(session, "atencion", { appointment: params.appointmentId });

    return NextResponse.json({ ok: true, item });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo cargar la consulta.";
    if (message.includes("no encontrada")) return NextResponse.json({ ok: false, error: message }, { status: 404 });
    return apiError(error, "No se pudo cargar la consulta.");
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: { appointmentId: string } }
) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["DOCTOR"]);

    const parsed = consultationDraftSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Borrador invalido." }, { status: 400 });
    }

    const item = await ConsultationsService.saveDraft({
      ...scopeFor(session),
      appointmentId: params.appointmentId,
      doctorId: session.userId,
      draft: parsed.data,
    });

    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return apiError(error, "No se pudo guardar el avance.");
  }
}
