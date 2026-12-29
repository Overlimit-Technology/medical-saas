import { NextResponse } from "next/server";
import { legacyCashGone } from "@/server/caja/legacyCash";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import {
  AppointmentConflictError,
  AppointmentsService,
  type AppointmentInput,
} from "@/server/appointments/AppointmentsService";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/server/notifications/email";
import { resolveEmailTemplate } from "@/server/notifications/emailTemplates";
import { resolveSingleClinicLabel } from "@/server/clinics/clinicDisplay";
import { SalaAccess } from "@/server/sala/SalaAccess";
import { InternalAlertsService } from "@/server/internal-alerts/InternalAlertsService";
import { publish } from "@/server/realtime/bus";
import { formatChile } from "@/lib/chileTime";
import { professionalName } from "@/lib/people/professionalName";

const appointmentUpdateSchema = z.object({
  patientId: z.string().min(1).optional(),
  doctorId: z.string().min(1).optional(),
  boxId: z.string().min(1).optional(),
  startAt: z.string().min(1).optional(),
  endAt: z.string().min(1).optional(),
  status: z.string().optional(),
  paymentStatus: z.string().optional(),
  paymentTreatmentId: z.string().min(1).optional(),
  paymentAmount: z.coerce.number().positive().optional(),
  paymentNotes: z.string().max(250).optional().nullable(),
  paymentMethod: z.enum(["CASH", "DEBIT", "CREDIT", "TRANSFER", "OTHER"]).optional().nullable(),
  notes: z.string().optional().nullable(),
  attentionTypeKey: z.string().max(80).optional().nullable(),
  // A qué viene: un tratamiento de la clínica.
  treatmentId: z.string().min(1).max(64).optional().nullable(),
  isOverbook: z.boolean().optional(),
  // PA11: salas y equipos de la cita (reemplaza la lista).
  resourceIds: z.array(z.string().min(1).max(64)).max(10).optional(),
  // PA08: por videollamada (false = presencial).
  video: z.boolean().optional(),
  videoLink: z.string().max(600).optional().nullable(),
});

const appointmentCancelSchema = z.object({
  reason: z.string().trim().min(1).max(250),
  cancelledBy: z.enum(["PATIENT", "STAFF"]).optional(),
});

function parseDate(value?: string) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date;
}

function formatDateTime(value: Date) {
  return formatChile(value, "full");
}

// GET /api/appointments/:id -> detalle; si es doctor, solo sus citas.
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["AGENDA", "CLINICAL_VISITS"]);
    const item = await AppointmentsService.getById({
      id: params.id,
      clinicId: session.clinicId,
      doctorId: session.role === "DOCTOR" ? session.userId : undefined,
    });

    if (!item) {
      return NextResponse.json({ ok: false, error: "Cita no encontrada." }, { status: 404 });
    }

    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return apiError(error, "No se pudo cargar la cita.");
  }
}

// PATCH /api/appointments/:id -> actualiza.
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "AGENDA", "edit");
    requireRole(session, ["ADMIN"], "AGENDA");

    const body = await req.json();
    const parsed = appointmentUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    }

    const startAt = parsed.data.startAt ? parseDate(parsed.data.startAt) : undefined;
    const endAt = parsed.data.endAt ? parseDate(parsed.data.endAt) : undefined;
    if ((parsed.data.startAt && !startAt) || (parsed.data.endAt && !endAt)) {
      return NextResponse.json({ ok: false, error: "Rango de horario inválido." }, { status: 400 });
    }

    if (parsed.data.status === "CANCELLED") {
      return NextResponse.json(
        { ok: false, error: "Para cancelar una cita debes usar el flujo de cancelación con motivo." },
        { status: 400 }
      );
    }

    const current = await prisma.appointment.findFirst({
      where: {
        id: params.id,
        clinicId: session.clinicId,
        doctorId: session.role === "DOCTOR" ? session.userId : undefined,
      },
      select: {
        id: true,
        doctorId: true,
        startAt: true,
        endAt: true,
        status: true,
      },
    });

    if (!current) {
      return NextResponse.json({ ok: false, error: "Cita no encontrada." }, { status: 404 });
    }

    if (session.role === "DOCTOR") {
      const hasNonStatusChanges =
        parsed.data.patientId !== undefined ||
        parsed.data.doctorId !== undefined ||
        parsed.data.boxId !== undefined ||
        parsed.data.startAt !== undefined ||
        parsed.data.endAt !== undefined ||
        parsed.data.paymentStatus !== undefined ||
        parsed.data.paymentTreatmentId !== undefined ||
        parsed.data.paymentAmount !== undefined ||
        parsed.data.paymentNotes !== undefined ||
        parsed.data.notes !== undefined ||
        parsed.data.attentionTypeKey !== undefined ||
        parsed.data.treatmentId !== undefined ||
        parsed.data.isOverbook !== undefined ||
        parsed.data.resourceIds !== undefined ||
        parsed.data.video !== undefined;

      if (hasNonStatusChanges || !parsed.data.status) {
        return NextResponse.json(
          { ok: false, error: "Como doctor solo puedes cambiar el estado de tus propias citas." },
          { status: 403 }
        );
      }
    } else {
      requireRole(session.role, ["ADMIN", "SECRETARY"]);
    }

    await SalaAccess.assertCanReassign(session, { id: params.id }, { doctorId: parsed.data.doctorId, patientId: parsed.data.patientId, startAt: startAt ?? undefined });

    const data: Partial<AppointmentInput> = {
      patientId: parsed.data.patientId,
      doctorId: parsed.data.doctorId,
      boxId: parsed.data.boxId,
      startAt: startAt ?? undefined,
      endAt: endAt ?? undefined,
      status: parsed.data.status,
      notes: parsed.data.notes,
      attentionTypeKey: parsed.data.attentionTypeKey,
      treatmentId: parsed.data.treatmentId,
      isOverbook: parsed.data.isOverbook,
      resourceIds: parsed.data.resourceIds,
      video: parsed.data.video,
      videoLink: parsed.data.videoLink,
    };

    const hasAppointmentChanges =
      data.patientId !== undefined ||
      data.doctorId !== undefined ||
      data.boxId !== undefined ||
      data.startAt !== undefined ||
      data.endAt !== undefined ||
      data.status !== undefined ||
      data.notes !== undefined ||
      data.attentionTypeKey !== undefined ||
      data.treatmentId !== undefined ||
      data.isOverbook !== undefined ||
      data.resourceIds !== undefined ||
      data.video !== undefined;

    const hasPaymentChanges =
      parsed.data.paymentStatus !== undefined ||
      parsed.data.paymentTreatmentId !== undefined ||
      parsed.data.paymentAmount !== undefined ||
      parsed.data.paymentNotes !== undefined;

    // 1.4: el cobro de la cita ya no se escribe en el modelo antiguo; se cobra en la caja por turno.
    if (hasPaymentChanges) return legacyCashGone();

    let item: Awaited<ReturnType<typeof AppointmentsService.update>> | null = null;

    if (hasAppointmentChanges) {
      try {
        item = await AppointmentsService.update(params.id, session.clinicId, {
          ...data,
          createdBy: session.userId,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "No se pudo actualizar la cita.";
        const lowerMessage = message.toLowerCase();
        if (lowerMessage.includes("conflict") || lowerMessage.includes("conflicto")) {
          const rangeLabel =
            startAt && endAt
              ? `${formatDateTime(startAt)} - ${formatDateTime(endAt)}`
              : "Rango no especificado";

          try {
            await InternalAlertsService.createAndDispatch({
              origin: new URL(req.url).origin,
              clinicId: session.clinicId,
              actorUserId: session.userId,
              actorRole: session.role,
              doctorId: parsed.data.doctorId ?? undefined,
              eventType: "APPOINTMENT_CONFLICT",
              title: "Conflicto de agenda detectado",
              message: `Se detecto conflicto al actualizar la cita ${params.id}. Rango: ${rangeLabel}.`,
              referenceType: "APPOINTMENT",
              referenceId: params.id,
            });
          } catch {
            // No interrumpir el flujo si falla la alerta interna.
          }
        }
        throw error;
      }
    }

    if (!item) {
      item = await AppointmentsService.getById({
        id: params.id,
        clinicId: session.clinicId,
        doctorId: session.role === "DOCTOR" ? session.userId : undefined,
      });
    }

    if (!item) {
      return NextResponse.json({ ok: false, error: "Cita no encontrada." }, { status: 404 });
    }

    const patientName = [item.patient.firstName, item.patient.lastName, item.patient.secondLastName ?? ""]
      .join(" ")
      .trim();
    const doctorName = professionalName(item.doctor);
    const notifyRolesForAction =
      session.role === "SECRETARY"
        ? (["ADMIN", "DOCTOR"] as const)
        : session.role === "DOCTOR"
          ? (["ADMIN", "SECRETARY"] as const)
        : (["ADMIN", "SECRETARY", "DOCTOR"] as const);
    const includeActorInInternalAlert = session.role === "ADMIN";

    const notificationWarning: string | null = null;
    const wasRescheduled =
      current.startAt.getTime() !== item.startAt.getTime() ||
      current.endAt.getTime() !== item.endAt.getTime();
    const becameNoShow = current.status !== "NO_SHOW" && item.status === "NO_SHOW";

    let internalAlertWarning: string | null = null;
    const internalAlertWarnings: string[] = [];

    if (wasRescheduled) {
      try {
        const alert = await InternalAlertsService.createAndDispatch({
          origin: new URL(req.url).origin,
          clinicId: session.clinicId,
          actorUserId: session.userId,
          actorRole: session.role,
          doctorId: item.doctorId,
          eventType: "APPOINTMENT_RESCHEDULED",
          title: "Cita reagendada",
          message: `Paciente: ${patientName || item.patient.firstName}. Doctor: ${doctorName}. Nueva fecha: ${formatDateTime(item.startAt)}.`,
          referenceType: "APPOINTMENT",
          referenceId: item.id,
          targetRoles: [...notifyRolesForAction],
          includeActor: includeActorInInternalAlert,
          dispatchEmail: false,
        });
        if (alert.warning) internalAlertWarnings.push(alert.warning);
      } catch (error) {
        internalAlertWarnings.push(
          error instanceof Error ? error.message : "No se pudo generar la alerta interna de reagendamiento."
        );
      }
    }

    if (becameNoShow) {
      try {
        const alert = await InternalAlertsService.createAndDispatch({
          origin: new URL(req.url).origin,
          clinicId: session.clinicId,
          actorUserId: session.userId,
          actorRole: session.role,
          doctorId: item.doctorId,
          eventType: "CUSTOM",
          title: "Paciente ausente (No show)",
          message: `Paciente: ${patientName || item.patient.firstName}. Doctor: ${doctorName}. Fecha: ${formatDateTime(item.startAt)}.`,
          referenceType: "APPOINTMENT",
          referenceId: item.id,
          targetRoles: [...notifyRolesForAction],
          includeActor: includeActorInInternalAlert,
        });
        if (alert.warning) internalAlertWarnings.push(alert.warning);
      } catch (error) {
        internalAlertWarnings.push(
          error instanceof Error ? error.message : "No se pudo generar la alerta interna de ausencia."
        );
      }
    }

    if (internalAlertWarnings.length > 0) {
      internalAlertWarning = internalAlertWarnings.join(" | ");
    }

    await publish(session.clinicId, "appointments");
    return NextResponse.json({ ok: true, item, notificationWarning, internalAlertWarning });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo actualizar la cita.";
    const lowerMessage = message.toLowerCase();
    const status = lowerMessage.includes("conflict") || lowerMessage.includes("conflicto") ? 409 : 400;
    const overbookable = error instanceof AppointmentConflictError && error.overbookable;
    return NextResponse.json({ ok: false, error: message, overbookable }, { status });
  }
}

// DELETE /api/appointments/:id -> cancela cita.
export async function DELETE(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "AGENDA", "delete");
    requireRole(session, ["ADMIN"], "AGENDA");

    const body = await req.json().catch(() => ({}));
    const parsed = appointmentCancelSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Debes ingresar un motivo de cancelación (máximo 250 caracteres)." },
        { status: 400 }
      );
    }
    const reason = parsed.data.reason;
    const cancelledBy = parsed.data.cancelledBy ?? "STAFF";

    const current = await prisma.appointment.findFirst({
      where: {
        id: params.id,
        clinicId: session.clinicId,
        doctorId: session.role === "DOCTOR" ? session.userId : undefined,
      },
      select: { id: true },
    });

    if (!current) {
      return NextResponse.json({ ok: false, error: "Cita no encontrada." }, { status: 404 });
    }

    const item = await AppointmentsService.cancel(params.id, session.clinicId, session.userId, reason);
    let notificationWarning: string | null = null;

    if (item.patient.email && cancelledBy !== "PATIENT") {
      const clinicLabel = await resolveSingleClinicLabel(session.clinicId);
      const patientName = [item.patient.firstName, item.patient.lastName, item.patient.secondLastName ?? ""]
        .join(" ")
        .trim();
      const doctorName = professionalName(item.doctor);

      const tpl = await resolveEmailTemplate(session.clinicId, "APPOINTMENT_CANCELLATION", {
        patientName: patientName || item.patient.firstName,
        doctorName,
        dateTime: formatDateTime(item.startAt),
        clinicName: clinicLabel,
        reason,
      });

      if (tpl.enabled) {
        const origin = new URL(req.url).origin;
        const sent = await sendEmail({
          origin,
          to: item.patient.email,
          subject: tpl.subject,
          html: tpl.body,
        });
        if (!sent.ok) {
          notificationWarning = sent.error;
        }
      }
    }

    const patientName = [item.patient.firstName, item.patient.lastName, item.patient.secondLastName ?? ""]
      .join(" ")
      .trim();
    const doctorName = professionalName(item.doctor);
    const internalTargetRoles =
      cancelledBy === "PATIENT"
        ? (["ADMIN", "SECRETARY", "DOCTOR"] as const)
        : session.role === "SECRETARY"
          ? (["ADMIN", "DOCTOR"] as const)
          : (["ADMIN", "SECRETARY", "DOCTOR"] as const);
    const includeActorInInternalAlert = session.role === "ADMIN" && internalTargetRoles.includes("ADMIN");
    const cancelledByLabel =
      cancelledBy === "PATIENT"
        ? "Paciente"
        : session.role === "SECRETARY"
          ? "Secretaria"
          : session.role === "DOCTOR"
            ? "Doctor"
            : "Administrador";

    let internalAlertWarning: string | null = null;
    try {
      const alert = await InternalAlertsService.createAndDispatch({
        origin: new URL(req.url).origin,
        clinicId: session.clinicId,
        actorUserId: session.userId,
        actorRole: session.role,
        doctorId: item.doctorId,
        eventType: "APPOINTMENT_CANCELLED",
        title: "Cita cancelada",
        message: `Paciente: ${patientName || item.patient.firstName}. Doctor: ${doctorName}. Fecha cancelada: ${formatDateTime(item.startAt)}. Cancelada por: ${cancelledByLabel}. Motivo: ${reason}.`,
        referenceType: "APPOINTMENT",
        referenceId: item.id,
        targetRoles: [...internalTargetRoles],
        includeActor: includeActorInInternalAlert,
      });
      internalAlertWarning = alert.warning;
    } catch (error) {
      internalAlertWarning = error instanceof Error ? error.message : "No se pudo generar la alerta interna.";
    }

    await publish(session.clinicId, "appointments");
    return NextResponse.json({ ok: true, item, notificationWarning, internalAlertWarning });
  } catch (error) {
    return apiError(error, "No se pudo cancelar la cita.");
  }
}
