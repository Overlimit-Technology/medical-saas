import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { canSeeClinical } from "@/lib/navigation";
import { PrescriptionError, PrescriptionService } from "@/server/prescriptions/PrescriptionService";

export const dynamic = "force-dynamic";

function fail(error: unknown, fallback: string) {
  if (error instanceof PrescriptionError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  return clinicalError(error, fallback);
}

const itemSchema = z.object({
  medicationId: z.string().max(40).nullable().optional(),
  drug: z.string().min(1).max(200),
  activeIngredient: z.string().max(300).nullable().optional(),
  form: z.string().max(120).nullable().optional(),
  strength: z.string().max(80).nullable().optional(),
  saleCondition: z.string().max(20).nullable().optional(),
  dose: z.string().max(80).default(""),
  frequency: z.string().max(80).default(""),
  duration: z.string().max(80).default(""),
  route: z.string().max(40).default(""),
  instructions: z.string().max(400).default(""),
});

/** 4.1 · Receta de la cita: borrador del profesional y recetas ya emitidas. */
export async function GET(_req: Request, { params }: { params: { appointmentId: string } }) {
  try {
    const session = await requireClinicSession();
    if (!canSeeClinical(session)) throw new Error("Acceso denegado.");
    await requireClinicalUnlock(session);
    return NextResponse.json({ ok: true, ...(await PrescriptionService.forAppointment(session, params.appointmentId)) });
  } catch (error) {
    return fail(error, "No se pudo cargar la receta.");
  }
}

/** Guarda el borrador (autoguardado). Solo el profesional de la cita. */
export async function PUT(req: Request, { params }: { params: { appointmentId: string } }) {
  try {
    const session = await requireClinicSession();
    await requireClinicalUnlock(session);
    const parsed = z.object({ items: z.array(itemSchema).max(20), generalIndications: z.string().max(4000).nullable().optional() }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Revisa los medicamentos de la receta." }, { status: 400 });
    return NextResponse.json({ ok: true, draft: await PrescriptionService.saveDraft(session, params.appointmentId, parsed.data) });
  } catch (error) {
    return fail(error, "No se pudo guardar la receta.");
  }
}
