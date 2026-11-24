import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { recordSuperAdminAction, type AuditActor } from "./audit";
import type { PlanDto } from "./dto";
import { GestionError } from "./errors";

// Catalogo de planes. Sin precios inventados: los valores los define el super admin. Sin DELETE: se desactiva.

const planFields = {
  name: z.string().trim().min(2, "El nombre debe tener al menos 2 caracteres.").max(60, "El nombre admite hasta 60 caracteres."),
  description: z.string().trim().max(300, "La descripcion admite hasta 300 caracteres.").nullable().optional(),
  monthlyPrice: z
    .number()
    .int("El precio debe ser un numero entero.")
    .min(0, "El precio no puede ser negativo.")
    .max(100_000_000, "El precio supera el maximo."),
  maxUsers: z.number().int().min(1, "El maximo de usuarios debe ser al menos 1.").max(10_000).nullable().optional(),
  aiMonthlyTokenQuota: z.number().int().min(0, "La cuota no puede ser negativa.").max(2_000_000_000).nullable().optional(),
  isActive: z.boolean().optional(),
};

export const planCreateSchema = z.object(planFields).strict();
export const planUpdateSchema = z
  .object({ ...planFields, name: planFields.name.optional(), monthlyPrice: planFields.monthlyPrice.optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "No hay cambios." });

type PlanRow = {
  id: string;
  name: string;
  description: string | null;
  monthlyPrice: Prisma.Decimal;
  maxUsers: number | null;
  aiMonthlyTokenQuota: number | null;
  isActive: boolean;
  _count: { clinics: number };
};

const planSelect = {
  id: true,
  name: true,
  description: true,
  monthlyPrice: true,
  maxUsers: true,
  aiMonthlyTokenQuota: true,
  isActive: true,
  _count: { select: { clinics: true } },
} as const;

export function toPlanDto(p: PlanRow): PlanDto {
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    monthlyPrice: Number(p.monthlyPrice),
    maxUsers: p.maxUsers,
    aiMonthlyTokenQuota: p.aiMonthlyTokenQuota,
    isActive: p.isActive,
    clinics: p._count.clinics,
  };
}

const snapshot = (p: PlanDto) => ({
  name: p.name,
  monthlyPrice: p.monthlyPrice,
  maxUsers: p.maxUsers,
  aiMonthlyTokenQuota: p.aiMonthlyTokenQuota,
  isActive: p.isActive,
});

export async function listPlans(includeInactive: boolean): Promise<PlanDto[]> {
  const rows = await prisma.plan.findMany({
    where: includeInactive ? {} : { isActive: true },
    orderBy: [{ isActive: "desc" }, { monthlyPrice: "asc" }, { name: "asc" }],
    select: planSelect,
  });
  return rows.map(toPlanDto);
}

async function nameTaken(name: string, exceptId?: string) {
  const row = await prisma.plan.findFirst({
    where: { name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  return Boolean(row);
}

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

export async function createPlan(input: z.infer<typeof planCreateSchema>, actor: AuditActor): Promise<PlanDto> {
  if (await nameTaken(input.name)) throw new GestionError("Ya existe un plan con ese nombre.", 409);
  try {
    return await prisma.$transaction(async (tx) => {
      const row = await tx.plan.create({
        data: {
          name: input.name,
          description: input.description?.trim() || null,
          monthlyPrice: new Prisma.Decimal(input.monthlyPrice),
          maxUsers: input.maxUsers ?? null,
          aiMonthlyTokenQuota: input.aiMonthlyTokenQuota ?? null,
          isActive: input.isActive ?? true,
        },
        select: planSelect,
      });
      const dto = toPlanDto(row);
      await recordSuperAdminAction(tx, {
        actor,
        clinicId: null,
        action: "PLAN_CREATE",
        summary: `Se creó el plan ${dto.name}.`,
        after: { planId: dto.id, ...snapshot(dto) },
      });
      return dto;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new GestionError("Ya existe un plan con ese nombre.", 409);
    throw error;
  }
}

/** Editar un plan NO cambia el precio guardado de los clientes que ya lo tienen. */
export async function updatePlan(planId: string, input: z.infer<typeof planUpdateSchema>, actor: AuditActor): Promise<PlanDto> {
  const current = await prisma.plan.findUnique({ where: { id: planId }, select: planSelect });
  if (!current) throw new GestionError("Plan no encontrado.", 404);
  if (input.name && (await nameTaken(input.name, planId))) throw new GestionError("Ya existe un plan con ese nombre.", 409);
  const before = toPlanDto(current);
  try {
    return await prisma.$transaction(async (tx) => {
      const row = await tx.plan.update({
        where: { id: planId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
          ...(input.monthlyPrice !== undefined ? { monthlyPrice: new Prisma.Decimal(input.monthlyPrice) } : {}),
          ...(input.maxUsers !== undefined ? { maxUsers: input.maxUsers } : {}),
          ...(input.aiMonthlyTokenQuota !== undefined ? { aiMonthlyTokenQuota: input.aiMonthlyTokenQuota } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
        select: planSelect,
      });
      const dto = toPlanDto(row);
      const what =
        input.isActive === false && before.isActive
          ? "Se desactivó"
          : input.isActive === true && !before.isActive
            ? "Se activó"
            : "Se editó";
      await recordSuperAdminAction(tx, {
        actor,
        clinicId: null,
        action: "PLAN_UPDATE",
        summary: `${what} el plan ${dto.name}.`,
        before: snapshot(before),
        after: { planId: dto.id, ...snapshot(dto) },
      });
      return dto;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new GestionError("Ya existe un plan con ese nombre.", 409);
    throw error;
  }
}
