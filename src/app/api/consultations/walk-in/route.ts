import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { openWalkIn } from "@/server/consultations/walkIn";
import { clinicalError } from "@/server/clinical/clinicalRoute";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ patientId: z.string().min(1).max(40), visitId: z.string().min(1).max(40).nullable().optional() });

/** Atención sin cita: devuelve la cita con que se abre la consulta. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["DOCTOR"]);
    requireAction(session, "CLINICAL_VISITS", "create");
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Elige a quién vas a atender." }, { status: 400 });
    const item = await openWalkIn({ clinicId: session.clinicId, doctorId: session.userId, ...parsed.data });
    return NextResponse.json({ ok: true, item }, { status: item.created ? 201 : 200 });
  } catch (error) {
    return clinicalError(error, "No se pudo abrir la atención.");
  }
}
