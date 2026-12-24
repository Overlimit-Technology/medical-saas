import { createElement } from "react";
import { prisma } from "@/lib/prisma";
import { ProfessionalPayoutEmail } from "@/emails/ProfessionalPayoutEmail";
import { renderEmail } from "@/emails/render";
import type {
  ProfessionalPayoutEmailDispatchResult,
  ProfessionalPayoutMonthResponse,
  ProfessionalPayoutRow,
  ProfessionalPayoutTreatmentBreakdown,
} from "@/domain/professional-payouts/entities/ProfessionalPayout";
import { ClinicSettingsService } from "@/server/clinic-settings/ClinicSettingsService";
import { resolveSingleClinicLabel } from "@/server/clinics/clinicDisplay";
import { sendEmail } from "@/server/notifications/email";
import { ProfessionalInvoicesService } from "@/server/professional-payouts/ProfessionalInvoicesService";
import { resolveEmailTemplate } from "@/server/notifications/emailTemplates";

function toNumber(value: { toString(): string } | number) {
  return Number(typeof value === "number" ? value : value.toString());
}

function parseMonthBounds(month: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) {
    throw new Error("Mes invalido. Usa el formato YYYY-MM.");
  }

  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;

  if (!Number.isInteger(year) || !Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11) {
    throw new Error("Mes invalido. Usa el formato YYYY-MM.");
  }

  return {
    from: new Date(year, monthIndex, 1),
    to: new Date(year, monthIndex + 1, 1),
  };
}

function isLiquidableAppointmentStatus(status: string) {
  return status === "COMPLETED" || status === "SCHEDULED" || status === "CONFIRMED";
}

function buildDoctorName(doctor: {
  email: string;
  profile: { firstName: string; lastName: string } | null;
}) {
  const firstName = doctor.profile?.firstName?.trim() ?? "";
  const lastName = doctor.profile?.lastName?.trim() ?? "";
  const fullName = `${firstName} ${lastName}`.trim();
  return fullName || doctor.email;
}

function formatMonthLabel(month: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, 1);
  return new Intl.DateTimeFormat("es-CL", {
    month: "long",
    year: "numeric",
  }).format(date);
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("es-CL", {
    style: "currency",
    currency: "CLP",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatPercentage(value: number) {
  return `${value.toFixed(2).replace(/\.?0+$/, "")}%`;
}

type DoctorAccumulator = {
  sessionCount: number;
  grossAmount: number;
  treatments: Map<string, ProfessionalPayoutTreatmentBreakdown>;
};

type ProfessionalPayoutDoctorRow = ProfessionalPayoutRow & {
  email: string;
};

/** Con algo que pagar en el mes fuera de las atenciones cobradas: ventas de la caja, bonos o anticipos, y boletas. */
async function idsWithMoney(clinicId: string, month: string, from: Date, to: Date) {
  const [sales, adjustments, invoices] = await Promise.all([
    prisma.saleItem.findMany({ where: { doctorId: { not: null }, sale: { clinicId, status: { notIn: ["VOIDED", "REFUNDED"] }, createdAt: { gte: from, lt: to } } }, select: { doctorId: true }, distinct: ["doctorId"] }),
    prisma.payoutAdjustment.findMany({ where: { clinicId, month, voidedAt: null }, select: { doctorId: true }, distinct: ["doctorId"] }),
    prisma.professionalInvoice.findMany({ where: { clinicId, month }, select: { doctorId: true } }),
  ]);
  return [...sales, ...adjustments, ...invoices].map((r) => r.doctorId).filter((id): id is string => Boolean(id));
}

export class ProfessionalPayoutsService {
  /** Lo cobrado por las atenciones de cada profesional en el mes (GC03 lo usa como base del modo «cobrado − clínica»). */
  static async getMonthlyPayoutRows(
    clinicId: string,
    month: string
  ): Promise<{
    settings: ProfessionalPayoutMonthResponse["settings"];
    professionals: ProfessionalPayoutDoctorRow[];
  }> {
    const { from, to } = parseMonthBounds(month);
    const now = new Date();

    const [settings, withMoney, payments] = await Promise.all([
      ClinicSettingsService.getProfessionalPayoutSettings(clinicId),
      idsWithMoney(clinicId, month, from, to),
      prisma.paymentHistory.findMany({
        where: {
          status: "PAID",
          appointmentId: { not: null },
          appointment: {
            clinicId,
            startAt: {
              gte: from,
              lt: to,
            },
          },
        },
        select: {
          amount: true,
          appointment: {
            select: {
              id: true,
              doctorId: true,
              status: true,
              startAt: true,
            },
          },
          patientTreatment: {
            select: {
              treatment: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
          },
        },
      }),
    ]);

    const payoutMap = new Map<string, DoctorAccumulator>();

    for (const payment of payments) {
      const appointment = payment.appointment;
      const doctorId = appointment?.doctorId;
      if (!appointment || !doctorId) continue;

      const appointmentStartAt = new Date(appointment.startAt);
      const isPastOrCurrentAppointment = appointmentStartAt.getTime() <= now.getTime();
      if (!isPastOrCurrentAppointment) continue;
      if (!isLiquidableAppointmentStatus(appointment.status)) continue;

      const treatment = payment.patientTreatment.treatment;
      const amount = toNumber(payment.amount);
      const current =
        payoutMap.get(doctorId) ??
        ({
          sessionCount: 0,
          grossAmount: 0,
          treatments: new Map<string, ProfessionalPayoutTreatmentBreakdown>(),
        } satisfies DoctorAccumulator);

      current.sessionCount += 1;
      current.grossAmount += amount;

      const treatmentCurrent = current.treatments.get(treatment.id) ?? {
        treatmentId: treatment.id,
        name: treatment.name,
        sessionCount: 0,
        grossAmount: 0,
      };

      treatmentCurrent.sessionCount += 1;
      treatmentCurrent.grossAmount += amount;
      current.treatments.set(treatment.id, treatmentCurrent);
      payoutMap.set(doctorId, current);
    }

    // Quienes están en el equipo, y quienes ya salieron pero tienen algo que cobrar del mes.
    const doctors = await prisma.user.findMany({
      where: {
        role: "DOCTOR",
        OR: [
          { status: "ACTIVE", clinicMemberships: { some: { clinicId, status: "ACTIVE" } } },
          { id: { in: [...Array.from(payoutMap.keys()), ...withMoney] } },
        ],
      },
      select: {
        id: true,
        email: true,
        status: true,
        profile: { select: { firstName: true, lastName: true } },
        doctorProfile: { select: { specialty: true } },
        clinicMemberships: { where: { clinicId, status: "ACTIVE" }, select: { id: true } },
      },
    });

    const professionals: ProfessionalPayoutDoctorRow[] = doctors.map((doctor) => {
      const summary = payoutMap.get(doctor.id);
      const treatments = Array.from(summary?.treatments.values() ?? []).map((item) => ({
        ...item,
        grossAmount: Number(item.grossAmount.toFixed(2)),
      }));

      treatments.sort((left, right) => {
        if (right.grossAmount !== left.grossAmount) {
          return right.grossAmount - left.grossAmount;
        }
        return left.name.localeCompare(right.name, "es");
      });

      return {
        doctorId: doctor.id,
        email: doctor.email,
        name: buildDoctorName(doctor),
        specialty: doctor.doctorProfile?.specialty?.trim() ?? "",
        former: doctor.status !== "ACTIVE" || !doctor.clinicMemberships.length,
        sessionCount: summary?.sessionCount ?? 0,
        grossAmount: Number((summary?.grossAmount ?? 0).toFixed(2)),
        treatments,
      };
    });

    return {
      settings,
      professionals,
    };
  }

  static async getMonthlyPayouts(
    clinicId: string,
    month: string
  ): Promise<ProfessionalPayoutMonthResponse> {
    const result = await this.getMonthlyPayoutRows(clinicId, month);

    return {
      settings: result.settings,
      professionals: result.professionals.map((professional) => ({
        doctorId: professional.doctorId,
        name: professional.name,
        specialty: professional.specialty,
        former: professional.former,
        sessionCount: professional.sessionCount,
        grossAmount: professional.grossAmount,
        treatments: professional.treatments,
      })),
    };
  }

  /**
   * Cierra el mes (GC03): aprueba las liquidaciones abiertas (congela montos con comisiones, bonos, descuentos y
   * anticipos en la boleta pendiente de cada profesional) y avisa por correo a cada uno con sus montos aprobados.
   */
  static async sendMonthlyPayoutEmails(input: {
    clinicId: string;
    month: string;
    origin: string;
    session: { userId: string; clinicId: string; role: string; permissions: readonly string[]; isSuperAdmin?: boolean };
  }): Promise<ProfessionalPayoutEmailDispatchResult> {
    const { approveMonth, getPayroll } = await import("@/server/professional-payouts/PayrollService");
    await approveMonth(input.session, input.month);
    const [{ professionals }, payroll, clinicLabel] = await Promise.all([
      this.getMonthlyPayoutRows(input.clinicId, input.month),
      getPayroll(input.session, input.month),
      resolveSingleClinicLabel(input.clinicId),
    ]);
    const settings = payroll.settings;

    const invoiceLink = `${input.origin}/mis-boletas?month=${encodeURIComponent(input.month)}`;
    const notifiedDoctorIds: string[] = [];
    const monthLabel = formatMonthLabel(input.month);
    let sentCount = 0;
    let failedCount = 0;
    let skippedCount = 0;
    const errors: string[] = [];

    for (const row of payroll.rows) {
      const amounts = row.frozen;
      // Solo se avisa lo aprobado (sin nada que liquidar no hay boleta).
      if (!amounts) {
        skippedCount += 1;
        continue;
      }
      const professional = professionals.find((p) => p.doctorId === row.doctorId);
      if (row.former) {
        // Ya no puede entrar a subir su boleta: el correo la llevaría a una página cerrada.
        skippedCount += 1;
        errors.push(`${row.name} ya no está en el equipo: descarga su liquidación y mándasela aparte.`);
        continue;
      }
      const recipientEmail = professional?.email.trim() ?? "";
      if (!recipientEmail) {
        skippedCount += 1;
        errors.push(`${row.name}: sin correo configurado.`);
        continue;
      }
      const commission = amounts.payMode === "COMMISSION";
      const hasAdjustments = amounts.bonusAmount + amounts.deductionAmount + amounts.advanceAmount > 0;

      const tpl = await resolveEmailTemplate(input.clinicId, "PROFESSIONAL_PAYOUT", {
        professionalName: row.name,
        month: monthLabel,
        clinicName: clinicLabel,
        grossAmount: formatCurrency(amounts.grossAmount),
        clinicRetention: formatCurrency(amounts.clinicRetentionAmount),
        siiRetention: formatCurrency(amounts.siiRetentionAmount),
        netAmount: formatCurrency(amounts.payableAmount),
      });

      if (!tpl.enabled) {
        skippedCount += 1;
        continue;
      }

      // Plantilla propia de la clinica si la editaron; si no, el correo con tabla de montos y boton de boleta.
      const html = tpl.customized
        ? tpl.body
        : (
            await renderEmail(
              createElement(ProfessionalPayoutEmail, {
                professionalName: row.name,
                monthLabel,
                clinicName: clinicLabel,
                grossAmount: formatCurrency(amounts.grossAmount),
                clinicLabel: commission ? "Clinica (segun tus comisiones)" : `Clinica (${formatPercentage(settings.clinicPercentage)})`,
                clinicRetention: formatCurrency(amounts.clinicRetentionAmount),
                siiLabel: `SII (${formatPercentage(settings.siiPercentage)})`,
                siiRetention: formatCurrency(amounts.siiRetentionAmount),
                netLabel: hasAdjustments ? "Total a pagar (con bonos, descuentos y anticipos)" : "Total a pagar",
                netAmount: formatCurrency(amounts.payableAmount),
                invoiceUrl: invoiceLink,
              }),
            )
          ).html;

      const result = await sendEmail({
        origin: input.origin,
        to: recipientEmail,
        subject: tpl.subject,
        html,
      });

      if (!result.ok) {
        failedCount += 1;
        errors.push(`${row.name}: ${result.error}`);
        continue;
      }

      sentCount += 1;
      notifiedDoctorIds.push(row.doctorId);
    }

    await ProfessionalInvoicesService.markNotified(input.clinicId, input.month, notifiedDoctorIds);

    return {
      sentCount,
      failedCount,
      skippedCount,
      warning: errors.length > 0 ? errors.join(" | ") : null,
    };
  }
}
