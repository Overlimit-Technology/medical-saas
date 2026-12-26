import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { normalizeId } from "@/lib/normalize";

export type PatientInput = {
  clinicId: string;
  firstName: string;
  lastName: string;
  secondLastName?: string | null;
  run: string;
  email?: string | null;
  phone?: string | null;
  birthDate?: Date | null;
  gender?: string | null;
  address?: string | null;
  city?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  occupation?: string | null;
  healthInsurance?: string | null;
  legalGuardianName?: string | null;
  legalGuardianRun?: string | null;
  /** Sesión 7: acepta recibir comunicaciones (correo/WhatsApp). null = no se ha preguntado. */
  communicationsConsent?: boolean | null;
  /** «Me interesa»: temas declarados (lib/events/audience). */
  interests?: string[];
};

const BLOCKING_APPOINTMENT_STATUSES = ["SCHEDULED", "CONFIRMED"] as const;

export class PatientsService {
  static async list(params: {
    clinicId: string;
    q?: string | null;
    page?: number;
    pageSize?: number;
  }) {
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 20;
    const skip = (page - 1) * pageSize;
    const q = params.q?.trim();
    const normalizedQ = q ? normalizeId(q) : "";

    const where: Prisma.PatientWhereInput = {
      clinicId: params.clinicId,
      isActive: true,
    };

    if (q) {
      // Cada palabra debe aparecer en algún campo: "juan perez" encuentra a Juan Pérez.
      const terms = q.split(/\s+/).filter(Boolean).slice(0, 5);
      where.AND = terms.map((term) => {
        const normalizedTerm = normalizeId(term);
        return {
          OR: [
            { firstName: { contains: term, mode: "insensitive" } },
            { lastName: { contains: term, mode: "insensitive" } },
            { secondLastName: { contains: term, mode: "insensitive" } },
            { run: { contains: term, mode: "insensitive" } },
            ...(normalizedTerm ? [{ runNormalized: { contains: normalizedTerm } }] : []),
            { email: { contains: term, mode: "insensitive" } },
            { phone: { contains: term } },
          ],
        } satisfies Prisma.PatientWhereInput;
      });
      if (normalizedQ && terms.length > 1 && /\d/.test(q)) {
        // RUT escrito con espacios: también se busca completo.
        where.OR = [{ AND: where.AND }, { runNormalized: { contains: normalizedQ } }];
        delete where.AND;
      }
    }

    const [items, total] = await Promise.all([
      prisma.patient.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: pageSize,
      }),
      prisma.patient.count({ where }),
    ]);

    // Próxima cita y última atención de cada paciente de la página (dos consultas agrupadas).
    const ids = items.map((p) => p.id);
    const now = new Date();
    const [next, last] = ids.length
      ? await Promise.all([
          prisma.appointment.groupBy({
            by: ["patientId"],
            where: { clinicId: params.clinicId, patientId: { in: ids }, startAt: { gte: now }, status: { in: ["SCHEDULED", "CONFIRMED"] } },
            _min: { startAt: true },
          }),
          prisma.appointment.groupBy({
            by: ["patientId"],
            where: { clinicId: params.clinicId, patientId: { in: ids }, status: "COMPLETED" },
            _max: { startAt: true },
          }),
        ])
      : [[], []];
    const nextBy = new Map(next.map((r) => [r.patientId, r._min.startAt]));
    const lastBy = new Map(last.map((r) => [r.patientId, r._max.startAt]));

    return {
      items: items.map((p) => ({ ...p, nextAppointmentAt: nextBy.get(p.id) ?? null, lastVisitAt: lastBy.get(p.id) ?? null })),
      total,
      page,
      pageSize,
    };
  }

  static async getById(clinicId: string, id: string) {
    return prisma.patient.findFirst({
      where: { id, clinicId },
      include: {
        appointments: {
          orderBy: { startAt: "desc" },
          take: 50,
          include: {
            doctor: { select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } },
          },
        },
      },
    });
  }

  static async create(input: PatientInput) {
    const runNormalized = normalizeId(input.run);

    const existing = await prisma.patient.findFirst({
      where: { clinicId: input.clinicId, runNormalized },
      select: { id: true, clinicId: true, isActive: true },
    });
    if (existing) {
      if (!existing.isActive) {
        return prisma.patient.update({
          where: { id: existing.id },
          data: {
            isActive: true,
            firstName: input.firstName,
            lastName: input.lastName,
            secondLastName: input.secondLastName ?? null,
            run: input.run,
            runNormalized,
            email: input.email ?? null,
            phone: input.phone ?? null,
            birthDate: input.birthDate ?? null,
            gender: input.gender ?? null,
            address: input.address ?? null,
            city: input.city ?? null,
            emergencyContactName: input.emergencyContactName ?? null,
            emergencyContactPhone: input.emergencyContactPhone ?? null,
            occupation: input.occupation || null,
            healthInsurance: input.healthInsurance || null,
            legalGuardianName: input.legalGuardianName || null,
            legalGuardianRun: input.legalGuardianRun || null,
            ...(input.communicationsConsent !== undefined
              ? { communicationsConsent: input.communicationsConsent, communicationsConsentAt: input.communicationsConsent === null ? null : new Date() }
              : {}),
          },
        });
      }

      throw new Error("El RUN ya está registrado.");
    }

    return prisma.patient.create({
      data: {
        clinicId: input.clinicId,
        firstName: input.firstName,
        lastName: input.lastName,
        secondLastName: input.secondLastName ?? null,
        run: input.run,
        runNormalized,
        email: input.email ?? null,
        phone: input.phone ?? null,
        birthDate: input.birthDate ?? null,
        gender: input.gender ?? null,
        address: input.address ?? null,
        city: input.city ?? null,
        emergencyContactName: input.emergencyContactName ?? null,
        emergencyContactPhone: input.emergencyContactPhone ?? null,
        occupation: input.occupation || null,
        healthInsurance: input.healthInsurance || null,
        legalGuardianName: input.legalGuardianName || null,
        legalGuardianRun: input.legalGuardianRun || null,
        communicationsConsent: input.communicationsConsent ?? null,
        communicationsConsentAt: input.communicationsConsent == null ? null : new Date(),
      },
    });
  }

  static async update(id: string, clinicId: string, input: Partial<PatientInput>) {
    const current = await prisma.patient.findFirst({ where: { id, clinicId } });
    if (!current) {
      throw new Error("Paciente no encontrado.");
    }

    const data: Prisma.PatientUpdateInput = {};

    if (input.firstName !== undefined) data.firstName = input.firstName;
    if (input.lastName !== undefined) data.lastName = input.lastName;
    if (input.secondLastName !== undefined) data.secondLastName = input.secondLastName ?? null;
    if (input.run !== undefined) data.run = input.run;
    if (input.email !== undefined) data.email = input.email ?? null;
    if (input.phone !== undefined) data.phone = input.phone ?? null;
    if (input.birthDate !== undefined) data.birthDate = input.birthDate ?? null;
    if (input.gender !== undefined) data.gender = input.gender ?? null;
    if (input.address !== undefined) data.address = input.address ?? null;
    if (input.city !== undefined) data.city = input.city ?? null;
    if (input.emergencyContactName !== undefined) {
      data.emergencyContactName = input.emergencyContactName ?? null;
    }
    if (input.emergencyContactPhone !== undefined) {
      data.emergencyContactPhone = input.emergencyContactPhone ?? null;
    }
    if (input.occupation !== undefined) data.occupation = input.occupation || null;
    if (input.healthInsurance !== undefined) data.healthInsurance = input.healthInsurance || null;
    if (input.legalGuardianName !== undefined) data.legalGuardianName = input.legalGuardianName || null;
    if (input.legalGuardianRun !== undefined) data.legalGuardianRun = input.legalGuardianRun || null;
    if (input.interests !== undefined) data.interests = input.interests;
    if (input.communicationsConsent !== undefined) {
      data.communicationsConsent = input.communicationsConsent;
      data.communicationsConsentAt = input.communicationsConsent === null ? null : new Date();
    }

    if (typeof input.run === "string") {
      const runNormalized = normalizeId(input.run);
      const exists = await prisma.patient.findFirst({
        where: {
          clinicId,
          runNormalized,
          NOT: { id },
        },
        select: { id: true },
      });
      if (exists) {
        throw new Error("El RUN ya estÃ¡ registrado. Ingresa un RUN diferente.");
      }
      data.runNormalized = runNormalized;
    }

    return prisma.patient.update({
      where: { id },
      data,
    });
  }

  static async remove(id: string, clinicId: string) {
    const current = await prisma.patient.findFirst({ where: { id, clinicId } });
    if (!current) {
      throw new Error("Paciente no encontrado.");
    }

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const hasTodayOrFutureAppointments = await prisma.appointment.count({
      where: {
        patientId: id,
        clinicId,
        startAt: { gte: startOfToday },
        status: { in: [...BLOCKING_APPOINTMENT_STATUSES] },
      },
    });

    if (hasTodayOrFutureAppointments > 0) {
      throw new Error("No se puede eliminar el paciente porque tiene citas de hoy o futuras.");
    }

    // La ficha clinica es un registro legal: nunca se borra el historial de un paciente.
    // Si tiene cualquier atención, receta, examen, documento, antecedente, imagen o pago, solo se desactiva.
    const history = await Promise.all([
      prisma.appointment.count({ where: { patientId: id, clinicId } }),
      prisma.clinicalRecord.count({ where: { patientId: id } }),
      prisma.clinicalVisit.count({ where: { patientId: id } }),
      prisma.observation.count({ where: { patientId: id } }),
      prisma.patientTreatment.count({ where: { patientId: id } }),
      prisma.treatmentPlan.count({ where: { patientId: id } }),
      prisma.patientImaging.count({ where: { patientId: id } }),
      prisma.imagingStudy.count({ where: { patientId: id } }),
      prisma.patientBackground.count({ where: { patientId: id } }),
      prisma.prescription.count({ where: { patientId: id } }),
      prisma.examOrder.count({ where: { patientId: id } }),
      prisma.examResult.count({ where: { patientId: id } }),
      prisma.patientDocument.count({ where: { patientId: id } }),
      prisma.consentRequest.count({ where: { patientId: id } }),
      prisma.clinicalAttachment.count({ where: { patientId: id } }),
      prisma.adverseEvent.count({ where: { patientId: id } }),
      prisma.sale.count({ where: { patientId: id } }),
      prisma.payment.count({ where: { patientId: id } }),
      prisma.budget.count({ where: { patientId: id } }),
    ]);

    if (history.some((count) => count > 0)) {
      await prisma.patient.update({ where: { id }, data: { isActive: false } });
      return { softDeleted: true, deletedAppointments: 0 };
    }

    try {
      await prisma.patient.delete({ where: { id } });
      return { softDeleted: false, deletedAppointments: 0 };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2003"
      ) {
        await prisma.patient.update({
          where: { id },
          data: { isActive: false },
        });
        return { softDeleted: true, deletedAppointments: 0 };
      }
      throw error;
    }
  }
}

