import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type CreateTreatmentInput = {
  name: string;
  price: number;
  fonasaCode?: string | null;
  controlEveryDays?: number | null;
  depositMode?: string | null;
  depositValue?: number | null;
};

type UpdateTreatmentInput = {
  name: string;
  price: number;
  fonasaCode?: string | null;
  controlEveryDays?: number | null;
  depositMode?: string | null;
  depositValue?: number | null;
};

function toNumber(value: { toString(): string } | number) {
  return Number(typeof value === "number" ? value : value.toString());
}

function parseNumericId(id: string) {
  if (!/^\d+$/.test(id)) return null;
  const parsed = Number(id);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function mapUniqueError(error: unknown): Error | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null;
  if (error.code !== "P2002") return null;

  const targets = Array.isArray(error.meta?.target) ? error.meta.target.map(String) : [];
  if (targets.includes("id")) {
    return new Error("El id del tratamiento ya existe.");
  }
  if (targets.includes("name")) {
    return new Error("El nombre del tratamiento ya existe.");
  }
  return new Error("Ya existe un tratamiento con esos datos.");
}

export class TreatmentsService {
  private static async normalizeLegacyIds(tx: Prisma.TransactionClient, clinicId: string) {
    // Los ids son globales: los números ocupados se cuentan en toda la plataforma,
    // pero solo se renumeran los tratamientos de esta sede.
    const rows = await tx.treatment.findMany({
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, clinicId: true },
    });

    const usedNumericIds = new Set<number>();
    const legacyIds: string[] = [];
    let maxNumericId = 0;

    for (const row of rows) {
      const numericId = parseNumericId(row.id);
      if (numericId === null) {
        if (row.clinicId === clinicId) legacyIds.push(row.id);
        continue;
      }

      usedNumericIds.add(numericId);
      if (numericId > maxNumericId) maxNumericId = numericId;
    }

    if (legacyIds.length === 0) return;

    let nextId = maxNumericId + 1;
    for (const legacyId of legacyIds) {
      while (usedNumericIds.has(nextId)) {
        nextId += 1;
      }

      await tx.treatment.update({
        where: { id: legacyId },
        data: { id: `${nextId}` },
      });

      usedNumericIds.add(nextId);
      nextId += 1;
    }
  }

  private static async getNextNumericId(tx: Prisma.TransactionClient) {
    const ids = await tx.treatment.findMany({
      select: { id: true },
    });

    let maxNumericId = 0;
    for (const row of ids) {
      const numericId = parseNumericId(row.id);
      if (numericId !== null && numericId > maxNumericId) {
        maxNumericId = numericId;
      }
    }

    return `${maxNumericId + 1}`;
  }

  static async list(clinicId: string) {
    const items = await prisma.$transaction(async (tx) => {
      await this.normalizeLegacyIds(tx, clinicId);

      return tx.treatment.findMany({
        where: { clinicId },
        select: {
          id: true,
          name: true,
          price: true,
          fonasaCode: true,
          controlEveryDays: true,
          depositMode: true,
          depositValue: true,
        },
      });
    });

    return items
      .map((item) => ({
        ...item,
        price: toNumber(item.price),
      }))
      .sort((a, b) => {
        const aId = parseNumericId(a.id) ?? Number.MAX_SAFE_INTEGER;
        const bId = parseNumericId(b.id) ?? Number.MAX_SAFE_INTEGER;
        if (aId !== bId) return aId - bId;
        return a.name.localeCompare(b.name, "es");
      });
  }

  static async create(clinicId: string, input: CreateTreatmentInput) {
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const item = await prisma.$transaction(async (tx) => {
          await this.normalizeLegacyIds(tx, clinicId);
          const nextId = await this.getNextNumericId(tx);

          return tx.treatment.create({
            data: {
              id: nextId,
              clinicId,
              name: input.name.trim(),
              price: input.price,
              fonasaCode: input.fonasaCode || null,
              controlEveryDays: input.controlEveryDays ?? null,
              depositMode: input.depositMode ?? null,
              depositValue: input.depositMode ? input.depositValue ?? null : null,
            },
            select: {
              id: true,
              name: true,
              price: true,
              fonasaCode: true,
              controlEveryDays: true,
              depositMode: true,
              depositValue: true,
            },
          });
        });

        return {
          ...item,
          price: toNumber(item.price),
        };
      } catch (error) {
        const mapped = mapUniqueError(error);
        if (!mapped) throw error;

        const isIdCollision = mapped.message.includes("id");
        if (isIdCollision && attempt < maxAttempts) {
          continue;
        }
        throw mapped;
      }
    }

    throw new Error("No se pudo generar un id numerico para el tratamiento.");
  }

  static async update(id: string, clinicId: string, input: UpdateTreatmentInput) {
    const current = await prisma.treatment.findFirst({
      where: { id, clinicId },
      select: { id: true },
    });
    if (!current) {
      throw new Error("Tratamiento no encontrado.");
    }

    try {
      const item = await prisma.treatment.update({
        where: { id },
        data: {
          name: input.name.trim(),
          price: input.price,
          ...(input.fonasaCode !== undefined ? { fonasaCode: input.fonasaCode || null } : {}),
          ...(input.controlEveryDays !== undefined ? { controlEveryDays: input.controlEveryDays } : {}),
          ...(input.depositMode !== undefined ? { depositMode: input.depositMode, depositValue: input.depositMode ? input.depositValue ?? null : null } : {}),
        },
        select: {
          id: true,
          name: true,
          price: true,
          fonasaCode: true,
          controlEveryDays: true,
          depositMode: true,
          depositValue: true,
        },
      });

      return {
        ...item,
        price: toNumber(item.price),
      };
    } catch (error) {
      const mapped = mapUniqueError(error);
      if (mapped) throw mapped;
      throw error;
    }
  }

  static async remove(id: string, clinicId: string) {
    const current = await prisma.treatment.findFirst({
      where: { id, clinicId },
      select: { id: true },
    });
    if (!current) {
      throw new Error("Tratamiento no encontrado.");
    }

    try {
      await prisma.treatment.delete({
        where: { id },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2003"
      ) {
        throw new Error(
          "No se puede eliminar el tratamiento porque tiene atenciones o pagos asociados."
        );
      }
      throw error;
    }
  }
}
