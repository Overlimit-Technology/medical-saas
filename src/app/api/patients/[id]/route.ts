import { NextResponse } from "next/server";
import { recordPatientConsent } from "@/server/consent/ConsentService";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { INTEREST_KEYS } from "@/lib/events/audience";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { PatientsService } from "@/server/patients/PatientsService";

const patientUpdateSchema = z.object({
  firstName: z.string().min(1).optional(),
  lastName: z.string().min(1).optional(),
  secondLastName: z.string().optional().nullable(),
  run: z.string().min(1).optional(),
  email: z.string().email().optional().nullable(),
  phone: z.string().optional().nullable(),
  birthDate: z.string().optional().nullable(),
  gender: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  city: z.string().optional().nullable(),
  emergencyContactName: z.string().optional().nullable(),
  emergencyContactPhone: z.string().optional().nullable(),
  occupation: z.string().trim().max(120).optional().nullable(),
  healthInsurance: z.string().trim().max(120).optional().nullable(),
  legalGuardianName: z.string().trim().max(120).optional().nullable(),
  legalGuardianRun: z.string().trim().max(120).optional().nullable(),
  communicationsConsent: z.boolean().optional().nullable(),
  interests: z.array(z.enum(INTEREST_KEYS)).max(INTEREST_KEYS.length).optional(),
  // 2.6: respuesta al consentimiento único en recepción (se guarda con versión, fecha y origen).
  consent: z.object({ accepted: z.boolean(), marketing: z.boolean() }).optional(),
});

export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]);
    const item = await PatientsService.getById(session.clinicId, params.id);
    if (!item) {
      return NextResponse.json({ ok: false, error: "Paciente no encontrado." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return apiError(error, "No se pudo cargar el paciente.");
  }
}

export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "PATIENTS", "edit");
    requireRole(session, ["ADMIN"], "PATIENTS");

    const body = await req.json();
    const parsed = patientUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    }

    const data = {
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      secondLastName: parsed.data.secondLastName,
      run: parsed.data.run,
      email: parsed.data.email,
      phone: parsed.data.phone,
      birthDate:
        parsed.data.birthDate === undefined
          ? undefined
          : parsed.data.birthDate === null
            ? null
            : new Date(parsed.data.birthDate),
      gender: parsed.data.gender,
      address: parsed.data.address,
      city: parsed.data.city,
      emergencyContactName: parsed.data.emergencyContactName,
      emergencyContactPhone: parsed.data.emergencyContactPhone,
      occupation: parsed.data.occupation,
      healthInsurance: parsed.data.healthInsurance,
      legalGuardianName: parsed.data.legalGuardianName,
      legalGuardianRun: parsed.data.legalGuardianRun,
      communicationsConsent: parsed.data.communicationsConsent,
      interests: parsed.data.interests,
    };

    const item = await PatientsService.update(params.id, session.clinicId, data);
    if (parsed.data.consent) {
      await recordPatientConsent({
        clinicId: session.clinicId,
        patientId: params.id,
        origin: "reception",
        accepted: parsed.data.consent.accepted,
        marketing: parsed.data.consent.accepted && parsed.data.consent.marketing,
        recordedByUserId: session.userId,
      });
    }
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo actualizar el paciente.";
    const status = message.includes("registrado") ? 409 : 400;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "PATIENTS", "delete");
    requireRole(session, ["ADMIN"], "PATIENTS");

    const result = await PatientsService.remove(params.id, session.clinicId);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo eliminar el paciente.";
    const status = message.includes("hoy o futuras") ? 409 : 400;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
