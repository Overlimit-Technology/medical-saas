import { prisma } from "@/lib/prisma";
import { Prisma, type FormFieldType, type TemplateType } from "@prisma/client";
import { TEXT_DOCUMENT_TYPES, unknownVariables, type DocumentTemplateType } from "@/lib/documents/documentTemplate";

type FieldInput = {
  label: string;
  fieldType: FormFieldType;
  position: number;
  isRequired: boolean;
  options?: string | null;
  defaultValue?: string | null;
};

type CreateTemplateInput = {
  name: string;
  description?: string | null;
  includeLogo?: boolean;
  templateType?: TemplateType;
  body?: string | null;
  fields: FieldInput[];
  /** Documento que este viene a reemplazar: se archiva en el mismo paso y sus fichas quedan como estaban. */
  replaces?: string | null;
};

type UpdateTemplateInput = {
  name?: string;
  description?: string | null;
  includeLogo?: boolean;
  isActive?: boolean;
  fields?: FieldInput[];
  body?: string | null;
};

type Actor = {
  userId: string;
  role: string;
};

const ADMIN_ONLY_TYPES: TemplateType[] = ["CONSENT", "ATTENDANCE_CERTIFICATE", "BUDGET", "GENERIC"];
/** Tipos de los que la sede tiene una sola plantilla activa. */
const SINGLE_TYPES: TemplateType[] = ["CONSENT", "ATTENDANCE_CERTIFICATE"];
/** Tipos que un profesional puede crear como propios (además de verlos los de la sede). */
const DOCTOR_TYPES: TemplateType[] = ["REPORT", "ORDER", "PRESCRIPTION"];
const isTextType = (t: TemplateType) => TEXT_DOCUMENT_TYPES.includes(t as DocumentTemplateType);
const hasText = (body: string | null | undefined) => Boolean(body && body.replace(/<[^>]*>/g, "").trim());

/** PA07: el texto solo puede usar datos del catálogo. */
function checkBody(body: string | null | undefined) {
  if (!body) return;
  const unknown = unknownVariables(body);
  if (unknown.length) throw new Error(`Datos desconocidos en el texto: ${unknown.map((k) => `{{${k}}}`).join(", ")}. Elige los datos desde la lista.`);
}

/** El nombre repetido, dicho para que se entienda. */
function friendly(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new Error("Ya existe un documento con ese nombre. Ponle otro.");
  throw error;
}

type Tx = Prisma.TransactionClient;

/** PA07: guarda la copia fija de la versión vigente (nombre, texto y campos). */
async function snapshot(tx: Tx, templateId: string, version: number, createdById: string) {
  const t = await tx.formTemplate.findUniqueOrThrow({
    where: { id: templateId },
    include: { fields: { orderBy: { position: "asc" } } },
  });
  await tx.formTemplateVersion.create({
    data: {
      templateId,
      version,
      name: t.name,
      body: t.body,
      fields: t.fields.map((f) => ({
        label: f.label,
        fieldType: f.fieldType,
        position: f.position,
        isRequired: f.isRequired,
        options: f.options,
        defaultValue: f.defaultValue,
      })),
      createdById,
    },
  });
}

function visibilityFilter(clinicId: string, actor: Actor, templateType?: TemplateType): Prisma.FormTemplateWhereInput {
  const typeFilter = templateType ? { templateType } : {};
  if (actor.role === "DOCTOR" && !templateType) {
    return {
      clinicId,
      templateType: { in: DOCTOR_TYPES },
      OR: [{ ownerDoctorId: actor.userId }, { ownerDoctorId: null }],
    };
  }
  if (actor.role === "DOCTOR" && DOCTOR_TYPES.includes(templateType!)) {
    return {
      clinicId,
      templateType,
      OR: [{ ownerDoctorId: actor.userId }, { ownerDoctorId: null }],
    };
  }
  return { clinicId, ...typeFilter };
}

function canModify(template: { ownerDoctorId: string | null; templateType: TemplateType }, actor: Actor): boolean {
  if (actor.role === "ADMIN") return true;
  if (ADMIN_ONLY_TYPES.includes(template.templateType)) return false;
  if (actor.role === "DOCTOR") {
    return template.ownerDoctorId === actor.userId;
  }
  return false;
}

export class FormTemplatesService {
  static async list(clinicId: string, actor: Actor, templateType?: TemplateType) {
    const rows = await prisma.formTemplate.findMany({
      where: {
        ...visibilityFilter(clinicId, actor, templateType),
        isActive: true,
      },
      include: {
        fields: { orderBy: { position: "asc" } },
        _count: { select: { clinicalRecords: true } },
        ownerDoctor: { select: { profile: { select: { firstName: true, lastName: true } } } },
      },
      orderBy: { name: "asc" },
    });
    return rows.map(({ ownerDoctor, ...t }) => ({ ...t, owner: ownerDoctor?.profile ? `${ownerDoctor.profile.firstName} ${ownerDoctor.profile.lastName}`.trim() : null }));
  }

  static async getById(id: string, clinicId: string) {
    const template = await prisma.formTemplate.findFirst({
      where: { id, clinicId },
      include: {
        fields: { orderBy: { position: "asc" } },
        _count: { select: { clinicalRecords: true } },
      },
    });
    if (!template) throw new Error("Plantilla no encontrada.");
    return template;
  }

  static async create(clinicId: string, actor: Actor, input: CreateTemplateInput) {
    if (!input.name.trim()) throw new Error("El nombre es obligatorio.");
    const templateType: TemplateType = input.templateType ?? "REPORT";
    // PA04: un consentimiento con texto se firma a distancia o en tableta (puede haber varios, uno por procedimiento).
    const textMode = isTextType(templateType) || (templateType === "CONSENT" && hasText(input.body));
    if (textMode ? !hasText(input.body) : !input.fields.length) {
      throw new Error(textMode ? "Escribe el texto del documento." : "Agrega al menos una pregunta.");
    }
    checkBody(input.body);

    if (ADMIN_ONLY_TYPES.includes(templateType) && actor.role !== "ADMIN") {
      throw new Error("Solo los administradores pueden crear este documento.");
    }
    const old = input.replaces ? await prisma.formTemplate.findFirst({ where: { id: input.replaces, clinicId, templateType, isActive: true } }) : null;
    if (input.replaces && !old) throw new Error("El documento que quieres cambiar ya no está.");
    if (old && !canModify(old, actor)) throw new Error("No puedes modificar este documento.");

    if (SINGLE_TYPES.includes(templateType) && !textMode) {
      const existing = await prisma.formTemplate.findFirst({
        where: { clinicId, templateType, isActive: true, body: null, ...(old ? { id: { not: old.id } } : {}) },
      });
      if (existing) {
        throw new Error("Ya existe un documento de este tipo. Ábrelo para cambiarlo.");
      }
    }

    const ownerDoctorId = old ? old.ownerDoctorId : actor.role === "DOCTOR" && DOCTOR_TYPES.includes(templateType) ? actor.userId : null;
    // El archivado conserva su nombre (aparece en las fichas ya llenadas); en los de un profesional no se puede repetir.
    const name = old?.ownerDoctorId && old.name === input.name.trim() ? `${old.name} (${old.version + 1})` : input.name.trim();

    return prisma.$transaction(
      async (tx) => {
        if (old) await tx.formTemplate.update({ where: { id: old.id }, data: { isActive: false } });
        const created = await tx.formTemplate.create({
          data: {
            clinicId,
            ownerDoctorId,
            name,
            description: input.description?.trim() || null,
            includeLogo: input.includeLogo ?? true,
            templateType,
            body: input.body ?? null,
            version: 1,
            fields: {
              create: input.fields.map((f, idx) => ({
                label: f.label.trim(),
                fieldType: f.fieldType,
                position: f.position ?? idx,
                isRequired: f.isRequired ?? false,
                options: f.options || null,
                defaultValue: f.defaultValue || null,
              })),
            },
          },
          include: {
            fields: { orderBy: { position: "asc" } },
          },
        });
        await snapshot(tx, created.id, 1, actor.userId);
        return created;
      },
      { timeout: 20_000, maxWait: 10_000 },
    ).catch(friendly);
  }

  static async update(id: string, clinicId: string, actor: Actor, input: UpdateTemplateInput) {
    const template = await prisma.formTemplate.findFirst({
      where: { id, clinicId },
      include: { _count: { select: { clinicalRecords: true } } },
    });
    if (!template) throw new Error("Plantilla no encontrada.");
    if (!canModify(template, actor)) throw new Error("No puedes modificar este documento.");
    if (input.body !== undefined) {
      if ((isTextType(template.templateType) || template.body) && !hasText(input.body)) throw new Error("Escribe el texto del documento.");
      checkBody(input.body);
    }
    if (input.fields && !input.fields.length && !isTextType(template.templateType)) throw new Error("Agrega al menos una pregunta.");

    const hasRecords = template._count.clinicalRecords > 0;
    // PA07: cambiar nombre, texto o campos crea una versión nueva (activar o quitar el logo no).
    const content =
      (input.name !== undefined && input.name.trim() !== template.name) ||
      (input.body !== undefined && input.body !== template.body) ||
      (!hasRecords && input.fields !== undefined);
    const nextVersion = content ? template.version + 1 : template.version;

    if (hasRecords) {
      return prisma.$transaction(
        async (tx) => {
          const updated = await tx.formTemplate.update({
            where: { id },
            data: {
              body: input.body !== undefined ? input.body : undefined,
              version: nextVersion,
              name: input.name?.trim() ?? template.name,
              description: input.description !== undefined ? input.description?.trim() || null : undefined,
              includeLogo: input.includeLogo !== undefined ? input.includeLogo : undefined,
              isActive: input.isActive !== undefined ? input.isActive : undefined,
            },
            include: {
              fields: { orderBy: { position: "asc" } },
              _count: { select: { clinicalRecords: true } },
            },
          });
          if (content) await snapshot(tx, id, nextVersion, actor.userId);
          return updated;
        },
        { timeout: 20_000, maxWait: 10_000 },
      ).catch(friendly);
    }

    return prisma.$transaction(
      async (tx) => {
        if (input.fields) {
          await tx.formTemplateField.deleteMany({ where: { templateId: id } });
        }

        const updated = await tx.formTemplate.update({
          where: { id },
          data: {
            body: input.body !== undefined ? input.body : undefined,
            version: nextVersion,
            name: input.name?.trim() ?? template.name,
            description: input.description !== undefined ? input.description?.trim() || null : undefined,
            includeLogo: input.includeLogo !== undefined ? input.includeLogo : undefined,
            isActive: input.isActive !== undefined ? input.isActive : undefined,
            ...(input.fields
              ? {
                  fields: {
                    create: input.fields.map((f, idx) => ({
                      label: f.label.trim(),
                      fieldType: f.fieldType,
                      position: f.position ?? idx,
                      isRequired: f.isRequired ?? false,
                      options: f.options || null,
                      defaultValue: f.defaultValue || null,
                    })),
                  },
                }
              : {}),
          },
          include: {
            fields: { orderBy: { position: "asc" } },
            _count: { select: { clinicalRecords: true } },
          },
        });
        if (content) await snapshot(tx, id, nextVersion, actor.userId);
        return updated;
      },
      { timeout: 20_000, maxWait: 10_000 },
    ).catch(friendly);
  }

  /** PA07: versiones guardadas de la plantilla (la más reciente primero). */
  static async versions(id: string, clinicId: string) {
    const template = await prisma.formTemplate.findFirst({
      where: { id, clinicId },
      select: { id: true },
    });
    if (!template) throw new Error("Plantilla no encontrada.");
    return prisma.formTemplateVersion.findMany({
      where: { templateId: id },
      orderBy: { version: "desc" },
      take: 50,
      select: { version: true, name: true, body: true, createdAt: true, createdById: true },
    });
  }

  static async remove(id: string, clinicId: string, actor: Actor) {
    const template = await prisma.formTemplate.findFirst({
      where: { id, clinicId },
      include: { _count: { select: { clinicalRecords: true } } },
    });
    if (!template) throw new Error("Plantilla no encontrada.");
    if (!canModify(template, actor)) throw new Error("No puedes eliminar este documento.");

    if (template._count.clinicalRecords > 0) {
      await prisma.formTemplate.update({
        where: { id },
        data: { isActive: false },
      });
      return;
    }

    await prisma.formTemplate.delete({ where: { id } });
  }
}
