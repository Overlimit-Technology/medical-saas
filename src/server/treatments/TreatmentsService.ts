import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { uniqueFields } from "@/lib/uniqueFields";

type CreateTreatmentInput = {
  name: string;
  price: number;
  fonasaCode?: string | null;
  controlEveryDays?: number | null;
  depositMode?: string | null;
  depositValue?: number | null;
  /** Quién lo hace: una atención de src/lib/booking/areas.ts. null = cualquiera. */
  area?: string | null;
};

type UpdateTreatmentInput = {
  name: string;
  price: number;
  fonasaCode?: string | null;
  controlEveryDays?: number | null;
  depositMode?: string | null;
  depositValue?: number | null;
  /** Quién lo hace: una atención de src/lib/booking/areas.ts. null = cualquiera. */
  area?: string | null;
};

const FIELDS = { id: true, name: true, price: true, fonasaCode: true, controlEveryDays: true, depositMode: true, depositValue: true, area: true } as const;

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

  const targets = uniqueFields(error);
  if (targets.includes("id")) {
    return new Error("El id del tratamiento ya existe.");
  }
  if (targets.includes("name")) {
    return new Error("Ya existe un tratamiento con ese nombre.");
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
        where: { clinicId, isActive: true },
        select: FIELDS,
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
          const data = {
            name: input.name.trim(),
            price: input.price,
            fonasaCode: input.fonasaCode || null,
            controlEveryDays: input.controlEveryDays ?? null,
            depositMode: input.depositMode ?? null,
            depositValue: input.depositMode ? input.depositValue ?? null : null,
            area: input.area ?? null,
          };
          // Si se había dejado de ofrecer uno con ese nombre, vuelve con los datos nuevos (conserva su historial).
          const retired = await tx.treatment.findFirst({ where: { clinicId, name: data.name, isActive: false }, select: { id: true } });
          if (retired) return tx.treatment.update({ where: { id: retired.id }, data: { ...data, isActive: true }, select: FIELDS });
          return tx.treatment.create({ data: { ...data, id: await this.getNextNumericId(tx), clinicId }, select: FIELDS });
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
          ...(input.area !== undefined ? { area: input.area } : {}),
          ...(input.depositMode !== undefined ? { depositMode: input.depositMode, depositValue: input.depositMode ? input.depositValue ?? null : null } : {}),
        },
        select: FIELDS,
      });

      return {
        ...item,
        price: toNumber(item.price),
      };
    } catch (error) {
      const mapped = mapUniqueError(error);
      if (mapped && (await prisma.treatment.count({ where: { clinicId, name: input.name.trim(), isActive: false } }))) {
        throw new Error(`«${input.name.trim()}» ya existe entre los que dejaste de ofrecer. Agrégalo de nuevo para recuperarlo.`);
      }
      if (mapped) throw mapped;
      throw error;
    }
  }

  /** Quita un tratamiento. Si ya se usó, deja de ofrecerse y el historial queda intacto. */
  static async remove(id: string, clinicId: string): Promise<{ retired: boolean }> {
    const current = await prisma.treatment.findFirst({
      where: { id, clinicId },
      select: { id: true },
    });
    if (!current) {
      throw new Error("Tratamiento no encontrado.");
    }

    const used = { treatmentId: id };
    const counts = await Promise.all([
      prisma.patientTreatment.count({ where: used }),
      prisma.treatmentPlanTreatment.count({ where: used }),
      prisma.saleItem.count({ where: used }),
      prisma.budgetItem.count({ where: used }),
      prisma.groupSession.count({ where: used }),
    ]);
    if (counts.some(Boolean)) {
      await prisma.treatment.update({ where: { id }, data: { isActive: false } });
      return { retired: true };
    }
    await prisma.treatment.delete({ where: { id } });
    return { retired: false };
  }
}
