import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { prisma } from "@/lib/prisma";
import { PHOTOS_CONSENT_TEXT, activeConsents, recordPhotoConsent } from "@/server/consents/PhotoConsent";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  scope: z.literal("PHOTOS"),
  signerName: z.string().trim().min(2, "Escribe el nombre de quien da el consentimiento.").max(120),
  relation: z.string().trim().max(60).nullable().optional(),
});

async function patientOf(clinicId: string, id: string) {
  return prisma.patient.findFirst({ where: { id, clinicId }, select: { id: true } });
}

/** PA14 · Consentimientos vigentes del paciente (solo alcance, quién y cuándo) y el texto del de fotos. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]);
    if (!(await patientOf(session.clinicId, params.id))) return NextResponse.json({ ok: false, error: "Paciente no encontrado." }, { status: 404 });
    const items = await activeConsents(session.clinicId, params.id);
    return NextResponse.json({ ok: true, items, photosText: PHOTOS_CONSENT_TEXT });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los consentimientos.");
  }
}

/** PA14 · Registra el consentimiento de fotos clínicas desde el panel de subida. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]);
    requireAction(session, "PATIENTS", "edit");
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    if (!(await patientOf(session.clinicId, params.id))) return NextResponse.json({ ok: false, error: "Paciente no encontrado." }, { status: 404 });
    const consent = await recordPhotoConsent({ clinicId: session.clinicId, patientId: params.id, signerName: parsed.data.signerName, relation: parsed.data.relation, actorId: session.userId });
    return NextResponse.json({ ok: true, consent }, { status: 201 });
  } catch (error) {
    return apiError(error, "No se pudo registrar el consentimiento.");
  }
}
