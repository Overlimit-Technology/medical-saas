import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { PortalError, resolvePortalClinic, type PortalClinic } from "./PortalAuthService";
import { readPortalSession } from "./portalSession";
import { SelfService, SelfServiceError, allowedActions, selfServiceRules } from "@/server/appointments/SelfService";
import { videoLinkForPatient } from "@/lib/agenda/videoCall";
import { professionalName } from "@/lib/people/professionalName";

// Horas antes de la cita en que el paciente todavia puede cancelar o confirmar desde el portal.
/** @deprecated PA15: el plazo es de cada sede (`selfServiceRules`). Se mantiene para enlaces antiguos. */
export const CANCEL_MIN_HOURS = 24;

export type PortalPatient = {
  id: string;
  accountId: string;
  firstName: string;
  lastName: string;
  secondLastName: string | null;
  run: string;
  email: string;
  phone: string | null;
  birthDate: Date | null;
  address: string | null;
  city: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  interests: unknown;
  createdAt: Date;
};

export type PortalContext = { clinic: PortalClinic; patient: PortalPatient };

async function loadContext(slug: string): Promise<PortalContext | "no-clinic" | "no-session"> {
  const clinic = await resolvePortalClinic(slug);
  if (!clinic) return "no-clinic";
  const session = await readPortalSession();
  if (!session || session.clinicId !== clinic.clinicId) return "no-session";

  const patient = await prisma.patient.findFirst({
    where: { id: session.patientId, clinicId: clinic.clinicId, isActive: true, portalAccount: { id: session.accountId } },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      secondLastName: true,
      run: true,
      phone: true,
      birthDate: true,
      address: true,
      city: true,
      emergencyContactName: true,
      emergencyContactPhone: true,
      interests: true,
      createdAt: true,
      portalAccount: { select: { id: true, email: true } },
    },
  });
  if (!patient?.portalAccount) return "no-session";

  const { portalAccount, ...rest } = patient;
  return { clinic, patient: { ...rest, accountId: portalAccount.id, email: portalAccount.email } };
}

/** Para paginas: 404 si el portal no existe, al ingreso si no hay sesion valida. */
export async function requirePortalPage(slug: string): Promise<PortalContext> {
  const ctx = await loadContext(slug);
  if (ctx === "no-clinic") notFound();
  if (ctx === "no-session") redirect(`/portal/${slug}/ingresar`);
  return ctx;
}

/**
 * Para las páginas de ingreso: ¿hay una sesión que el panel aceptaría? Mira la cuenta en la base y no solo la cookie;
 * si no, una cookie de una cuenta borrada o de una ficha desactivada mandaba del ingreso al panel y de vuelta, sin fin.
 */
export async function hasValidPortalSession(slug: string): Promise<boolean> {
  const ctx = await loadContext(slug);
  return ctx !== "no-clinic" && ctx !== "no-session";
}

/** Para rutas de API: lanza PortalError (401/404) en vez de redirigir. */
export async function requirePortalApi(slug: string): Promise<PortalContext> {
  const ctx = await loadContext(slug);
  if (ctx === "no-clinic") throw new PortalError("El portal no está disponible.");
  if (ctx === "no-session") throw new PortalError("Tu sesión terminó. Vuelve a ingresar.");
  return ctx;
}

const doctorSelect = {
  profile: { select: { firstName: true, lastName: true } },
  doctorProfile: { select: { specialty: true, profession: { select: { name: true } } } },
} as const;

type DoctorRow = {
  profile: { firstName: string; lastName: string } | null;
  doctorProfile: { specialty: string | null; profession: { name: string } | null } | null;
};

function doctorName(doctor: DoctorRow) {
  return professionalName(doctor);
}

function doctorSpecialty(doctor: DoctorRow) {
  return doctor.doctorProfile?.specialty?.trim() || doctor.doctorProfile?.profession?.name || "Atención general";
}

export type PortalAppointment = {
  id: string;
  startAt: Date;
  endAt: Date;
  status: "SCHEDULED" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW";
  paymentStatus: "PENDING" | "PAID" | "WAIVED";
  doctorName: string;
  specialty: string;
  boxName: string;
  planName: string | null;
  sessionIndex: number | null;
  canChange: boolean;
  /** PA15: cancelar todavía dentro del plazo de la sede. */
  canCancel: boolean;
  /** F-015: cambiar la hora todavía dentro del plazo de la sede. */
  canReschedule: boolean;
  /** PA08: solo si es por videollamada y todavía sirve. */
  videoLink: string | null;
};

export class PortalService {
  /** Contadores del menu: citas por confirmar y pagos pendientes. */
  static async badges(ctx: PortalContext) {
    const [pendingAppointments, pendingPayments, pendingConsents] = await Promise.all([
      prisma.appointment.count({
        where: { clinicId: ctx.clinic.clinicId, patientId: ctx.patient.id, status: "SCHEDULED", startAt: { gt: new Date() } },
      }),
      prisma.paymentHistory.count({ where: { status: "PENDING", patientTreatment: { patientId: ctx.patient.id } } }),
      // F-019: consentimientos por firmar.
      prisma.consentRequest.count({ where: { clinicId: ctx.clinic.clinicId, patientId: ctx.patient.id, status: "PENDING", expiresAt: { gt: new Date() } } }),
    ]);
    return { pendingAppointments, pendingPayments, pendingConsents };
  }

  static async appointments(ctx: PortalContext): Promise<PortalAppointment[]> {
    const rows = await prisma.appointment.findMany({
      where: { clinicId: ctx.clinic.clinicId, patientId: ctx.patient.id },
      orderBy: { startAt: "asc" },
      select: {
        id: true,
        startAt: true,
        endAt: true,
        status: true,
        paymentStatus: true,
        planSessionIndex: true,
        videoLink: true,
        box: { select: { name: true } },
        treatmentPlan: { select: { name: true } },
        doctor: { select: doctorSelect },
      },
    });
    const rules = await selfServiceRules(ctx.clinic.clinicId);
    const now = new Date();
    return rows.map((row) => ({
      id: row.id,
      startAt: row.startAt,
      endAt: row.endAt,
      status: row.status,
      paymentStatus: row.paymentStatus,
      doctorName: doctorName(row.doctor),
      specialty: doctorSpecialty(row.doctor),
      boxName: row.box.name,
      planName: row.treatmentPlan?.name ?? null,
      sessionIndex: row.planSessionIndex,
      // PA15: confirmar hasta que empieza; cancelar dentro del plazo de la sede.
      canChange: allowedActions(row, rules, now).confirm,
      canCancel: allowedActions(row, rules, now).cancel,
      canReschedule: allowedActions(row, rules, now).reschedule,
      videoLink: videoLinkForPatient(row, now),
    }));
  }

  /** Confirma o cancela una cita propia con las reglas comunes de autogestión (PA15: plazos de la sede). */
  static async changeAppointment(
    ctx: PortalContext,
    appointmentId: string,
    action: "confirm" | "cancel" | "reschedule",
    input: { newStartAt?: string; doctorId?: string | null } = {},
    meta: { ip?: string | null; userAgent?: string | null; origin?: string } = {}
  ): Promise<{ startAt?: string }> {
    const scope = { clinicId: ctx.clinic.clinicId, patientId: ctx.patient.id };
    try {
      if (action === "confirm") await SelfService.confirm(scope, appointmentId, "portal", meta);
      else if (action === "cancel") await SelfService.cancel(scope, appointmentId, "portal", meta);
      else {
        // F-015: cambiar a otra hora libre, con las mismas reglas que el enlace del recordatorio.
        const r = await SelfService.reschedule(scope, appointmentId, { newStartAt: input.newStartAt ?? "", doctorId: input.doctorId ?? null }, "portal", meta);
        return { startAt: r.startAt };
      }
      return {};
    } catch (error) {
      // El portal muestra sus errores con su propio formato.
      if (error instanceof SelfServiceError) throw new PortalError(error.message);
      throw error;
    }
  }

  /** F-015: horas libres para mover una cita propia (mismo cálculo que la reserva online). */
  static async rescheduleSlots(ctx: PortalContext, appointmentId: string, options: { fromDate?: string; doctorId?: string | null }) {
    try {
      return await SelfService.slots({ clinicId: ctx.clinic.clinicId, patientId: ctx.patient.id }, appointmentId, options);
    } catch (error) {
      if (error instanceof SelfServiceError) throw new PortalError(error.message);
      throw error;
    }
  }

  static async plans(ctx: PortalContext) {
    const plans = await prisma.treatmentPlan.findMany({
      where: { clinicId: ctx.clinic.clinicId, patientId: ctx.patient.id },
      orderBy: [{ status: "asc" }, { startsAt: "desc" }],
      select: {
        id: true,
        name: true,
        notes: true,
        status: true,
        startsAt: true,
        endsAt: true,
        treatments: { orderBy: { position: "asc" }, select: { treatment: { select: { name: true } } } },
        appointments: {
          orderBy: { startAt: "asc" },
          select: { id: true, status: true, startAt: true, planSessionIndex: true, doctor: { select: doctorSelect } },
        },
      },
    });
    return plans.map((plan) => {
      const sessions = plan.appointments.filter((a) => a.status !== "CANCELLED");
      const next = sessions.find((a) => (a.status === "SCHEDULED" || a.status === "CONFIRMED") && a.startAt > new Date());
      return {
        id: plan.id,
        name: plan.name,
        notes: plan.notes,
        status: plan.status,
        startsAt: plan.startsAt,
        endsAt: plan.endsAt,
        treatments: plan.treatments.map((t) => t.treatment.name),
        total: sessions.length,
        done: sessions.filter((a) => a.status === "COMPLETED").length,
        missed: sessions.filter((a) => a.status === "NO_SHOW").length,
        next: next ? { startAt: next.startAt, doctorName: doctorName(next.doctor) } : null,
        professional: sessions[0] ? doctorName(sessions[0].doctor) : null,
      };
    });
  }

  static async payments(ctx: PortalContext) {
    const rows = await prisma.paymentHistory.findMany({
      where: { patientTreatment: { patientId: ctx.patient.id } },
      orderBy: { recordedAt: "desc" },
      select: {
        id: true,
        status: true,
        amount: true,
        recordedAt: true,
        notes: true,
        patientTreatment: { select: { treatment: { select: { name: true } } } },
        appointment: { select: { startAt: true, clinicId: true } },
      },
    });
    return rows
      .filter((row) => !row.appointment || row.appointment.clinicId === ctx.clinic.clinicId)
      .map((row) => ({
        id: row.id,
        status: row.status,
        amount: Number(row.amount),
        date: row.appointment?.startAt ?? row.recordedAt,
        concept: row.patientTreatment.treatment.name,
      }));
  }

  /** 3.2 · Cuentas abiertas de la caja por turno con saldo del paciente (se pueden pagar en línea). */
  static async openSales(ctx: PortalContext) {
    const rows = await prisma.sale.findMany({
      where: { clinicId: ctx.clinic.clinicId, patientId: ctx.patient.id, status: { in: ["OPEN", "PARTIAL"] }, balance: { gt: 0 } },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, number: true, balance: true, createdAt: true, items: { select: { description: true }, take: 3 } },
    });
    return rows.map((row) => ({
      id: row.id,
      number: row.number,
      balance: row.balance,
      date: row.createdAt,
      concept: row.items.map((i) => i.description).filter(Boolean).join(", ") || `Cuenta N° ${row.number}`,
    }));
  }

  static async documents(ctx: PortalContext) {
    // Solo lo que el equipo decidió mostrar. La observación y la lectura son del equipo clínico y no salen aquí; los
    // estudios de imágenes tienen su propia lista (DicomReviewService.portalStudies).
    const rows = await prisma.patientImaging.findMany({
      where: { clinicId: ctx.clinic.clinicId, patientId: ctx.patient.id, sharedAt: { not: null }, removedAt: null, imagingStudyId: null },
      orderBy: { studiedAt: "desc" },
      select: { id: true, studyName: true, doctorName: true, status: true, imageUrl: true, storageKey: true, mimeType: true, studiedAt: true },
    });
    // PA14: el archivo se ve solo por la ruta autenticada del portal (nunca la dirección real).
    return rows.map(({ imageUrl, storageKey, ...row }) => ({
      ...row,
      fileUrl: imageUrl || storageKey ? `/api/portal/${ctx.clinic.slug}/documentos/${row.id}/archivo` : null,
    }));
  }

  static async updateProfile(
    ctx: PortalContext,
    data: { phone: string; address: string; city: string; emergencyContactName: string; emergencyContactPhone: string; interests?: string[] }
  ) {
    await prisma.patient.update({
      where: { id: ctx.patient.id },
      data: {
        phone: data.phone.trim() || null,
        address: data.address.trim() || null,
        city: data.city.trim() || null,
        emergencyContactName: data.emergencyContactName.trim() || null,
        emergencyContactPhone: data.emergencyContactPhone.trim() || null,
        ...(data.interests ? { interests: data.interests } : {}),
      },
    });
  }
}
