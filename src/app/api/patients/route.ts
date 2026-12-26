import { NextResponse } from "next/server";
import { recordPatientConsent } from "@/server/consent/ConsentService";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { resolveSingleClinicLabel } from "@/server/clinics/clinicDisplay";
import { PatientsService } from "@/server/patients/PatientsService";
import { sendEmail } from "@/server/notifications/email";
import { resolveEmailTemplate } from "@/server/notifications/emailTemplates";

const patientCreateSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  secondLastName: z.string().optional().nullable(),
  run: z.string().min(1),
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
  // 2.6: respuesta al consentimiento único en recepción (se guarda con versión, fecha y origen).
  consent: z.object({ accepted: z.boolean(), marketing: z.boolean() }).optional(),
});

export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["PATIENTS", "CLINICAL_VISITS"]);
    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q");
    const page = Number(searchParams.get("page") ?? "1");
    const pageSize = Number(searchParams.get("pageSize") ?? "20");

    const data = await PatientsService.list({
      clinicId: session.clinicId,
      q,
      page: Number.isFinite(page) ? page : 1,
      pageSize: Number.isFinite(pageSize) ? pageSize : 20,
    });

    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los pacientes.");
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "PATIENTS", "create");
    requireRole(session, ["ADMIN"], "PATIENTS");

    const body = await req.json();
    const parsed = patientCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    }

    const birthDate = parsed.data.birthDate ? new Date(parsed.data.birthDate) : null;

    const item = await PatientsService.create({
      clinicId: session.clinicId,
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      secondLastName: parsed.data.secondLastName,
      run: parsed.data.run,
      email: parsed.data.email,
      phone: parsed.data.phone,
      birthDate,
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
    });
    if (parsed.data.consent) {
      await recordPatientConsent({
        clinicId: session.clinicId,
        patientId: item.id,
        origin: "reception",
        accepted: parsed.data.consent.accepted,
        marketing: parsed.data.consent.accepted && parsed.data.consent.marketing,
        recordedByUserId: session.userId,
      });
    }

    let notificationWarning: string | null = null;
    if (item.email) {
      const clinicLabel = await resolveSingleClinicLabel(session.clinicId);
      const tpl = await resolveEmailTemplate(session.clinicId, "PATIENT_WELCOME", {
        firstName: item.firstName,
        clinicName: clinicLabel,
      });

      if (tpl.enabled) {
        const origin = new URL(req.url).origin;
        const sent = await sendEmail({
          origin,
          to: item.email,
          subject: tpl.subject,
          html: tpl.body,
        });
        if (!sent.ok) {
          notificationWarning = sent.error;
        }
      }
    }

    return NextResponse.json({ ok: true, item, notificationWarning }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo crear el paciente.";
    const status = message.includes("registrado") ? 409 : 400;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
