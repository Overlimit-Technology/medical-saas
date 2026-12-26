import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { canSeeClinical } from "@/lib/navigation";
import { CARE_REASONS } from "@/lib/clinical/careReasons";
import { requireClinicSession } from "@/server/auth/requireSession";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { careOf, openWithReason } from "@/server/clinical/CareAccess";

export const dynamic = "force-dynamic";

async function clinicalPatient(patientId: string) {
  const session = await requireClinicSession();
  if (!canSeeClinical(session)) throw new Error("Acceso denegado.");
  const patient = await prisma.patient.findFirst({ where: { id: patientId, clinicId: session.clinicId }, select: { id: true } });
  if (!patient) throw new Error("Persona no encontrada.");
  return session;
}

/** GET /api/patients/:id/care -> ¿puedo abrir esta ficha, o tengo que elegir un motivo? */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await clinicalPatient(params.id);
    return NextResponse.json({ ok: true, item: await careOf(session, params.id) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return clinicalError(error, "No se pudo revisar el acceso a la ficha.");
  }
}

const schema = z.object({ reason: z.enum(CARE_REASONS.map((r) => r.key) as [string, ...string[]]) });

/** POST {reason} -> abre la ficha de alguien a quien no atiendo. Queda registrado y se avisa a quien la atiende. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await clinicalPatient(params.id);
    await requireClinicalUnlock(session);
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Elige un motivo." }, { status: 400 });
    return NextResponse.json({ ok: true, item: await openWithReason(session, params.id, body.data.reason as (typeof CARE_REASONS)[number]["key"], req) });
  } catch (error) {
    return clinicalError(error, "No se pudo abrir la ficha.");
  }
}
