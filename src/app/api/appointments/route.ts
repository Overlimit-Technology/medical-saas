import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { AppointmentConflictError, AppointmentsService } from "@/server/appointments/AppointmentsService";
import { InternalAlertsService } from "@/server/internal-alerts/InternalAlertsService";
import { PatientsService } from "@/server/patients/PatientsService";
import { sendEmail } from "@/server/notifications/email";
import { resolveEmailTemplate } from "@/server/notifications/emailTemplates";
import { resolveSingleClinicLabel } from "@/server/clinics/clinicDisplay";
import { publish } from "@/server/realtime/bus";
import { actionLinkHtml, dayActionLink } from "@/server/appointments/actionLink";
import { formatChile } from "@/lib/chileTime";
import { professionalName } from "@/lib/people/professionalName";
import { VideoCallService } from "@/server/video/VideoCallService";
import { afterResponse } from "@/server/http/afterResponse";

const appointmentCreateSchema = z.object({
  patientId: z.string().min(1),
  doctorId: z.string().min(1),
  boxId: z.string().min(1),
  treatmentPlanId: z.string().min(1).optional().nullable(),
  planSessionIndex: z.coerce.number().int().positive().optional().nullable(),
  startAt: z.string().min(1),
  endAt: z.string().min(1),
  patientFirstName: z.string().min(1).optional(),
  patientLastName: z.string().min(1).optional(),
  patientEmail: z.string().email().optional().nullable(),
  patientPhone: z.string().optional().nullable(),
  status: z.string().optional(),
  paymentStatus: z.string().optional(),
  notes: z.string().optional().nullable(),
  attentionTypeKey: z.string().max(80).optional().nullable(),
  // A qué viene: un tratamiento de la clínica.
  treatmentId: z.string().min(1).max(64).optional().nullable(),
  isOverbook: z.boolean().optional(),
  // PA11: salas y equipos elegidos a mano.
  resourceIds: z.array(z.string().min(1).max(64)).max(10).optional(),
  // PA08: por videollamada, con el enlace fijo del profesional o uno propio.
  video: z.boolean().optional(),
  videoLink: z.string().max(600).optional().nullable(),
});

function parseDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date;
}

function formatDateTime(value: Date) {
  return formatChile(value, "full");
}

// Lista citas de la clínica; si es doctor, las filtra al usuario autenticado.
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["AGENDA", "CLINICAL_VISITS"]);
    const { searchParams } = new URL(req.url);

    const from = parseDate(searchParams.get("from"));
    const to = parseDate(searchParams.get("to"));
    const doctorId = searchParams.get("doctorId");
    const patientId = searchParams.get("patientId");
    const treatmentPlanId = searchParams.get("treatmentPlanId");
    const status = searchParams.get("status");
    const q = searchParams.get("q");

    const data = await AppointmentsService.list({
      clinicId: session.clinicId,
      from,
      to,
      doctorId: session.role === "DOCTOR" ? session.userId : doctorId,
      patientId,
      treatmentPlanId,
      status,
      q,
    });

    return NextResponse.json({ ok: true, items: data });
  } catch (error) {
    return apiError(error, "No se pudieron cargar las citas.");
  }
}

// Crea una cita. Admin/Secretaria pueden asignar cualquier doctor.
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "AGENDA", "create");
    requireRole(session, ["ADMIN"], ["AGENDA", "CLINICAL_VISITS"]);

    const body = await req.json();
    const parsed = appointmentCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    }

    const startAt = parseDate(parsed.data.startAt);
    const endAt = parseDate(parsed.data.endAt);
    if (!startAt || !endAt || endAt <= startAt) {
      return NextResponse.json({ ok: false, error: "Rango de horario inválido." }, { status: 400 });
    }

    const patientFirstName = parsed.data.patientFirstName?.trim();
    const patientLastName = parsed.data.patientLastName?.trim();
    const patientEmail =
      typeof parsed.data.patientEmail === "string" ? parsed.data.patientEmail.trim() || null : parsed.data.patientEmail;
    const patientPhone =
      typeof parsed.data.patientPhone === "string" ? parsed.data.patientPhone.trim() || null : parsed.data.patientPhone;

    if ((parsed.data.patientFirstName !== undefined && !patientFirstName) ||
        (parsed.data.patientLastName !== undefined && !patientLastName)) {
      return NextResponse.json(
        { ok: false, error: "Nombre y apellido del paciente son obligatorios." },
        { status: 400 }
      );
    }

    if (
      parsed.data.patientFirstName !== undefined ||
      parsed.data.patientLastName !== undefined ||
      parsed.data.patientEmail !== undefined ||
      parsed.data.patientPhone !== undefined
    ) {
      await PatientsService.update(parsed.data.patientId, session.clinicId, {
        firstName: patientFirstName,
        lastName: patientLastName,
        email: patientEmail,
        phone: patientPhone,
      });
    }

    let item: Awaited<ReturnType<typeof AppointmentsService.create>>;
    try {
      item = await AppointmentsService.create({
        clinicId: session.clinicId,
        patientId: parsed.data.patientId,
        doctorId: parsed.data.doctorId,
        boxId: parsed.data.boxId,
        treatmentPlanId: parsed.data.treatmentPlanId ?? null,
        planSessionIndex: parsed.data.planSessionIndex ?? null,
        startAt,
        endAt,
        status: parsed.data.status,
        paymentStatus: parsed.data.paymentStatus,
        notes: parsed.data.notes,
        attentionTypeKey: parsed.data.attentionTypeKey ?? null,
        treatmentId: parsed.data.treatmentId ?? null,
        isOverbook: parsed.data.isOverbook === true,
        resourceIds: parsed.data.resourceIds,
        video: parsed.data.video,
        videoLink: parsed.data.videoLink,
        createdBy: session.userId,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo crear la cita.";
      const lowerMessage = message.toLowerCase();
      if (lowerMessage.includes("conflict") || lowerMessage.includes("conflicto")) {
        try {
          await InternalAlertsService.createAndDispatch({
            origin: new URL(req.url).origin,
            clinicId: session.clinicId,
            actorUserId: session.userId,
            actorRole: session.role,
            doctorId: parsed.data.doctorId,
            eventType: "APPOINTMENT_CONFLICT",
            title: "Conflicto de agenda detectado",
            message: `Se detecto conflicto al crear una cita. PacienteId: ${parsed.data.patientId}. DoctorId: ${parsed.data.doctorId}. Rango: ${formatDateTime(startAt)} - ${formatDateTime(endAt)}.`,
            referenceType: "APPOINTMENT",
          });
        } catch {
          // No interrumpir el flujo si falla la alerta interna.
        }
      }
      throw error;
    }

    const patientName = [item.patient.firstName, item.patient.lastName, item.patient.secondLastName ?? ""]
      .join(" ")
      .trim();
    const doctorName = professionalName(item.doctor);

    const notificationWarning: string | null = null;

    let internalAlertWarning: string | null = null;
    try {
      const alert = await InternalAlertsService.createAndDispatch({
        origin: new URL(req.url).origin,
        clinicId: session.clinicId,
        actorUserId: session.userId,
        actorRole: session.role,
        doctorId: item.doctorId,
        eventType: "APPOINTMENT_CREATED",
        title: item.isOverbook ? "Sobrecupo agendado" : "Nueva cita agendada",
        message: `${item.isOverbook ? "SOBRECUPO. " : ""}Paciente: ${patientName || item.patient.firstName}. Doctor: ${doctorName}. Fecha: ${formatDateTime(item.startAt)}.`,
        referenceType: "APPOINTMENT",
        referenceId: item.id,
        dispatchEmail: false,
      });
      internalAlertWarning = alert.warning;
    } catch (error) {
      internalAlertWarning = error instanceof Error ? error.message : "No se pudo generar la alerta interna.";
    }

    // Correo de confirmación al paciente: nunca hace esperar a quien agenda.
    if (item.patient.email) {
      afterResponse(async () => {
        try {
          const origin = new URL(req.url).origin;
          const clinicLabel = await resolveSingleClinicLabel(session.clinicId);
          const tpl = await resolveEmailTemplate(session.clinicId, "APPOINTMENT_CONFIRMATION", {
            patientName: patientName || item.patient.firstName,
            doctorName,
            dateTime: formatDateTime(item.startAt),
            clinicName: clinicLabel,
          });
          if (tpl.enabled) {
            // PA15: la confirmación lleva el enlace para confirmar, cancelar o cambiar la hora.
            const link = actionLinkHtml(dayActionLink({ clinicId: session.clinicId, patientId: item.patient.id, startAt: new Date(item.startAt) }));
            await sendEmail({ origin, to: item.patient.email!, subject: tpl.subject, html: `${tpl.body}${item.videoLink ? VideoCallService.emailHtml([{ link: item.videoLink }]) : ""}${link}` });
          }
        } catch {
          // No interrumpir el flujo si falla el email
        }
      });
    }

    await publish(session.clinicId, "appointments");
    return NextResponse.json({ ok: true, item, notificationWarning, internalAlertWarning }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo crear la cita.";
    const lowerMessage = message.toLowerCase();
    const status = lowerMessage.includes("conflict") || lowerMessage.includes("conflicto") ? 409 : 400;
    const overbookable = error instanceof AppointmentConflictError && error.overbookable;
    return NextResponse.json({ ok: false, error: message, overbookable }, { status });
  }
}
