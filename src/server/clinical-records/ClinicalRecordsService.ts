import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { diffValues, recordVersion } from "@/server/clinical/ClinicalVersions";
import { formatChile } from "@/lib/chileTime";
import { professionalName } from "@/lib/people/professionalName";
import { AUTHOR_AREA, ReservedNoteError, reservedFor, type Viewer } from "@/server/clinical/CareAccess";
import { ensureClinicalKeyReady } from "@/server/security/clinicalCanary";
import { decryptField, encryptField } from "@/server/security/fieldCrypto";

type ValueInput = {
  fieldId: string;
  value: string;
};

type CreateRecordInput = {
  appointmentId?: string | null;
  templateId: string;
  patientId: string;
  values: ValueInput[];
};

type UpdateRecordInput = {
  values: ValueInput[];
};

const LIST_INCLUDE = {
  template: { select: { id: true, name: true, includeLogo: true } },
  doctor: { select: { id: true, profile: { select: { firstName: true, lastName: true, signatureUrl: true } }, ...AUTHOR_AREA } },
  values: { include: { field: { select: { id: true, label: true, fieldType: true, position: true, isRequired: true, options: true } } } },
} satisfies Prisma.ClinicalRecordInclude;

type ListRow = Prisma.ClinicalRecordGetPayload<{ include: typeof LIST_INCLUDE }>;

/** Lo escrito en la ficha se guarda cifrado. Las fichas de antes están en texto plano y se leen igual. */
const openValues = <T extends { value: string }>(values: T[]): T[] => values.map((v) => ({ ...v, value: decryptField(v.value) }));
const sealValues = (values: ValueInput[]) => values.filter((v) => v.value.trim() !== "").map((v) => ({ fieldId: v.fieldId, value: encryptField(v.value) }));

/** Cada ficha tal como la puede ver quien mira: la edita quien la escribió, y las de salud mental ajenas salen sin contenido. */
async function forViewer(viewer: Viewer, rows: ListRow[]) {
  if (!rows.length) return [];
  const reserved = await reservedFor(viewer, rows[0].patientId);
  return rows.map(({ doctor: { doctorProfile, ...doctor }, ...row }) => {
    const area = reserved({ doctorId: row.doctorId, doctor: { doctorProfile } });
    return {
      ...row,
      doctor,
      canEdit: row.doctorId === viewer.userId,
      reserved: area,
      ...(area ? { template: { ...row.template, name: "Ficha reservada" }, values: [] } : { values: openValues(row.values) }),
    };
  });
}

export class ClinicalRecordsService {
  static async listByAppointment(viewer: Viewer, appointmentId: string) {
    return forViewer(
      viewer,
      await prisma.clinicalRecord.findMany({ where: { clinicId: viewer.clinicId, appointmentId }, include: LIST_INCLUDE, orderBy: { createdAt: "desc" } }),
    );
  }

  static async listByPatient(viewer: Viewer, patientId: string) {
    return forViewer(
      viewer,
      await prisma.clinicalRecord.findMany({ where: { clinicId: viewer.clinicId, patientId }, include: LIST_INCLUDE, orderBy: { createdAt: "desc" } }),
    );
  }

  static async getById(viewer: Viewer, id: string) {
    const found = await prisma.clinicalRecord.findFirst({
      where: { id, clinicId: viewer.clinicId },
      include: {
        template: {
          include: { fields: { orderBy: { position: "asc" } } },
        },
        patient: { select: { id: true, firstName: true, lastName: true, run: true } },
        doctor: {
          select: {
            id: true,
            profile: { select: { firstName: true, lastName: true, signatureUrl: true } },
            ...AUTHOR_AREA,
          },
        },
        values: {
          include: {
            field: { select: { id: true, label: true, fieldType: true, position: true } },
          },
        },
      },
    });
    if (!found) throw new Error("Ficha clínica no encontrada.");
    const { doctor: { doctorProfile, ...doctor }, ...record } = found;
    const area = (await reservedFor(viewer, record.patientId))({ doctorId: record.doctorId, doctor: { doctorProfile } });
    if (area) throw new ReservedNoteError(area);
    return { ...record, values: openValues(record.values), doctor };
  }

  static async create(clinicId: string, doctorId: string, input: CreateRecordInput) {
    await ensureClinicalKeyReady();
    const appointmentId = input.appointmentId ?? null;

    const appointment = appointmentId
      ? await prisma.appointment.findFirst({
          where: { id: appointmentId, clinicId },
        })
      : null;

    if (appointmentId && !appointment) throw new Error("Cita no encontrada.");

    const template = await prisma.formTemplate.findFirst({
      where: {
        id: input.templateId,
        clinicId,
        isActive: true,
        OR: [{ ownerDoctorId: doctorId }, { ownerDoctorId: null }],
      },
      include: { fields: true },
    });
    if (!template) throw new Error("Plantilla no encontrada o inactiva.");

    const patient = await prisma.patient.findFirst({
      where: { id: input.patientId, clinicId },
    });
    if (!patient) throw new Error("Paciente no encontrado.");

    const doctor = await prisma.user.findFirst({
      where: { id: doctorId },
      include: { profile: true },
    });

    const clinic = await prisma.clinic.findFirst({ where: { id: clinicId } });

    const valuesMap = new Map(input.values.map((v) => [v.fieldId, v.value]));

    for (const field of template.fields) {
      if (field.fieldType === "VARIABLE") {
        const variableKey = field.options ?? "";
        const autoValue = resolveVariable(variableKey, { patient, doctor, appointment, clinic });
        valuesMap.set(field.id, autoValue);
      }
      if (field.fieldType === "SIGNATURE" && !valuesMap.has(field.id)) {
        valuesMap.set(field.id, "");
      }
    }

    const fieldMap = new Map(template.fields.map((f) => [f.id, f]));
    for (const field of template.fields) {
      if (field.isRequired && field.fieldType !== "VARIABLE" && field.fieldType !== "SIGNATURE") {
        const val = valuesMap.get(field.id);
        if (!val || !val.trim()) {
          throw new Error(`El campo "${field.label}" es obligatorio.`);
        }
      }
    }

    for (const fieldId of Array.from(valuesMap.keys())) {
      if (!fieldMap.has(fieldId)) {
        throw new Error(`Campo "${fieldId}" no pertenece a la plantilla.`);
      }
    }

    const created = await prisma.clinicalRecord.create({
      data: {
        clinicId,
        appointmentId,
        templateId: input.templateId,
        patientId: input.patientId,
        doctorId,
        values: {
          create: sealValues(Array.from(valuesMap.entries()).map(([fieldId, value]) => ({ fieldId, value }))),
        },
      },
      include: {
        template: { select: { id: true, name: true, includeLogo: true } },
        values: {
          include: {
            field: { select: { id: true, label: true, fieldType: true, position: true } },
          },
        },
      },
    });
    return { ...created, values: openValues(created.values) };
  }

  static async update(id: string, clinicId: string, doctorId: string, input: UpdateRecordInput) {
    await ensureClinicalKeyReady();
    const record = await prisma.clinicalRecord.findFirst({
      where: { id, clinicId },
    });
    if (!record) throw new Error("Ficha clínica no encontrada.");
    if (record.doctorId !== doctorId) throw new Error("Solo quien escribió esta ficha puede cambiarla. Si falta algo, agrega una nueva.");

    return prisma.$transaction(async (tx) => {
      // PA03: la edición queda como versión (campos por su nombre, antes y después cifrados).
      const previous = openValues(await tx.clinicalRecordValue.findMany({ where: { clinicalRecordId: id }, select: { fieldId: true, value: true, field: { select: { label: true } } } }));
      const labels = new Map(previous.map((v) => [v.fieldId, v.field?.label ?? v.fieldId]));
      const missing = input.values.map((v) => v.fieldId).filter((f) => !labels.has(f));
      if (missing.length) {
        for (const f of await tx.formTemplateField.findMany({ where: { id: { in: missing } }, select: { id: true, label: true } })) labels.set(f.id, f.label);
      }
      const byField = diffValues(
        Object.fromEntries(previous.map((v) => [v.fieldId, v.value])),
        Object.fromEntries(input.values.map((v) => [v.fieldId, v.value])),
      );
      await recordVersion(tx, {
        clinicId,
        patientId: record.patientId,
        recordType: "template_record",
        recordId: id,
        authorId: doctorId,
        diff: Object.fromEntries(Object.entries(byField).map(([f, d]) => [labels.get(f) ?? f, d])),
      });
      await tx.clinicalRecordValue.deleteMany({
        where: { clinicalRecordId: id },
      });

      const updated = await tx.clinicalRecord.update({
        where: { id },
        data: {
          values: {
            create: sealValues(input.values),
          },
        },
        include: {
          template: { select: { id: true, name: true, includeLogo: true } },
          values: {
            include: {
              field: { select: { id: true, label: true, fieldType: true, position: true } },
            },
          },
        },
      });
      return { ...updated, values: openValues(updated.values) };
    });
  }
}

type ResolveContext = {
  patient: { firstName: string; lastName: string; run?: string | null } | null;
  doctor: { profile: { firstName: string; lastName: string } | null } | null;
  appointment: {
    startAt?: Date;
    notes?: string | null;
  } | null;
  clinic: { name: string } | null;
};

function resolveVariable(key: string, ctx: ResolveContext): string {
  const { patient, doctor, appointment, clinic } = ctx;
  switch (key) {
    case "patient_full_name":
      return patient ? `${patient.firstName} ${patient.lastName}`.trim() : "";
    case "patient_rut":
      return patient?.run ?? "";
    case "doctor_full_name":
      return professionalName(doctor, "");
    case "doctor_specialty":
      return "";
    case "appointment_date":
      return appointment?.startAt
        ? formatChile(appointment.startAt, "date")
        : "";
    case "appointment_time":
      return appointment?.startAt
        ? formatChile(appointment.startAt, "time")
        : "";
    case "clinic_name":
      return clinic?.name ?? "";
    case "treatment":
      return appointment?.notes ?? "";
    default:
      return "";
  }
}
