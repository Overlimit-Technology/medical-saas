/**
 * XC13 · Esquema de campos por sede. Administración ajusta los bloques y campos de los tipos de atención de fábrica
 * de su sede; cada guardado crea una versión fija (quién, cuándo y qué cambió). Las consultas ya registradas no
 * cambian: al iniciar una atención se copia la definición completa a `ClinicalVisit.attentionSnapshot`.
 */
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_ATTENTION_TYPES,
  NOTE_FORMAT_KEYS,
  SPECIALTY_LABEL,
  findDefaultType,
  specialtiesFor,
  type AttentionBlock,
  type AttentionTypeDef,
  type NoteFormat,
} from "@/lib/clinical/attentionTypes";
import {
  AttentionSchemaError,
  applySchema,
  canonical,
  diffSchemas,
  diffSummary,
  validateAttentionBlocks,
  type SchemaOverride,
} from "@/lib/clinical/attentionSchema";
import { AuditService } from "@/server/audit/AuditService";

export class AttentionSchemaHttpError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = "AttentionSchemaHttpError";
  }
}

type Actor = { clinicId: string; userId: string };

/** Los tipos de fábrica que se pueden ajustar: todos menos «Atención libre», que justamente no tiene campos. */
export const editableDefaults = () => DEFAULT_ATTENTION_TYPES.filter((t) => !t.key.endsWith(".libre"));

function factoryOf(key: string): AttentionTypeDef {
  const def = findDefaultType(key);
  if (!def || key.endsWith(".libre")) throw new AttentionSchemaHttpError("Tipo de atención no encontrado.", 404);
  return def;
}

const asBlocks = (v: unknown) => (Array.isArray(v) ? (v as AttentionBlock[]) : []);
const asNote = (v: string | null): NoteFormat | null => (v && (NOTE_FORMAT_KEYS as string[]).includes(v) ? (v as NoteFormat) : null);

async function namesOf(ids: Array<string | null>) {
  const list = Array.from(new Set(ids.filter((x): x is string => Boolean(x))));
  if (!list.length) return new Map<string, string>();
  const users = await prisma.user.findMany({
    where: { id: { in: list } },
    select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } },
  });
  return new Map(users.map((u) => [u.id, `${u.profile?.firstName ?? ""} ${u.profile?.lastName ?? ""}`.trim() || u.email]));
}

export const AttentionSchemasService = {
  /** Esquemas activos de la sede, por clave del tipo de fábrica. Si la tabla aún no existe, ninguno. */
  async overrides(clinicId: string, keys?: string[]): Promise<Map<string, SchemaOverride>> {
    const rows = await prisma.attentionSchema
      .findMany({
        where: { clinicId, active: true, ...(keys ? { typeKey: { in: keys } } : {}) },
        select: { typeKey: true, version: true, blocks: true, noteFormat: true, durationMinutes: true },
      })
      .catch(() => []);
    return new Map(
      rows.map((r) => [r.typeKey, { version: r.version, blocks: asBlocks(r.blocks), noteFormat: asNote(r.noteFormat), durationMinutes: r.durationMinutes }]),
    );
  },

  /** Definición efectiva de un tipo de fábrica en la sede. */
  async effective(clinicId: string, def: AttentionTypeDef): Promise<AttentionTypeDef> {
    const map = await this.overrides(clinicId, [def.key]);
    return applySchema(def, map.get(def.key));
  },

  /** Especialidades de quienes atienden en la sede, para mostrar primero esas fichas. */
  async specialtiesInUse(clinicId: string) {
    const people = await prisma.clinicMembership.findMany({
      where: { clinicId, status: "ACTIVE", user: { doctorProfile: { isNot: null } } },
      select: { user: { select: { doctorProfile: { select: { specialty: true, profession: { select: { slug: true } } } } } } },
    });
    const profiles = people.map((p) => p.user.doctorProfile).filter((d) => d?.profession?.slug || d?.specialty?.trim());
    return new Set(profiles.flatMap((d) => specialtiesFor(d?.profession?.slug, d?.specialty)));
  },

  /** Lista para administración: cada tipo de fábrica con su especialidad y si la sede lo ajustó. */
  async list(clinicId: string) {
    const inUse = await this.specialtiesInUse(clinicId);
    const rows = await prisma.attentionSchema.findMany({
      where: { clinicId },
      select: { typeKey: true, version: true, active: true, blocks: true, durationMinutes: true, updatedAt: true, updatedById: true },
    });
    const byKey = new Map(rows.map((r) => [r.typeKey, r]));
    const who = await namesOf(rows.map((r) => r.updatedById));
    return editableDefaults().map((t) => {
      const row = byKey.get(t.key);
      const blocks = row?.active ? asBlocks(row.blocks) : t.blocks;
      return {
        key: t.key,
        specialty: t.specialty,
        specialtyLabel: SPECIALTY_LABEL[t.specialty],
        inUse: inUse.has(t.specialty),
        minutes: (row?.active && row.durationMinutes) || t.durationMinutes,
        name: t.name,
        description: t.description,
        classicStages: Boolean(t.classicStages),
        fields: blocks.reduce((n, b) => n + b.fields.length, 0),
        customized: Boolean(row?.active),
        version: row?.version ?? 0,
        updatedAt: row ? row.updatedAt.toISOString() : null,
        updatedBy: row?.updatedById ? (who.get(row.updatedById) ?? "") : "",
      };
    });
  },

  /** Un tipo: la definición de fábrica, la efectiva y el historial de versiones. */
  async get(clinicId: string, key: string) {
    const factory = factoryOf(key);
    const row = await prisma.attentionSchema.findUnique({
      where: { clinicId_typeKey: { clinicId, typeKey: key } },
      include: { versions: { orderBy: { version: "desc" }, take: 50 } },
    });
    const who = await namesOf(row?.versions.map((v) => v.createdById) ?? []);
    const current = row?.active
      ? applySchema(factory, { version: row.version, blocks: asBlocks(row.blocks), noteFormat: asNote(row.noteFormat), durationMinutes: row.durationMinutes })
      : factory;
    return {
      factory,
      current,
      customized: Boolean(row?.active),
      version: row?.version ?? 0,
      versions: (row?.versions ?? []).map((v) => ({
        version: v.version,
        active: v.active,
        summary: v.summary,
        blocks: asBlocks(v.blocks),
        noteFormat: asNote(v.noteFormat),
        durationMinutes: v.durationMinutes,
        createdAt: v.createdAt.toISOString(),
        author: (v.createdById && who.get(v.createdById)) || "",
      })),
    };
  },

  /**
   * Guarda una versión nueva. `baseVersion` es la versión que el administrador tenía abierta: si otra persona guardó
   * entre medio, se rechaza (409) para no pisar su cambio.
   */
  async save(actor: Actor, key: string, input: { blocks: unknown; noteFormat?: string | null; durationMinutes?: number | null; baseVersion: number }) {
    const factory = factoryOf(key);
    let blocks: AttentionBlock[];
    try {
      blocks = validateAttentionBlocks(input.blocks, { typeKey: key, steps: factory.steps?.map((s) => s.id) });
    } catch (e) {
      if (e instanceof AttentionSchemaError) throw new AttentionSchemaHttpError(e.message, 400);
      throw e;
    }
    const noteFormat = asNote(input.noteFormat ?? null);
    if (input.noteFormat && !noteFormat) throw new AttentionSchemaHttpError("El formato de nota no es válido.", 400);
    // Sin nota de evolución y sin bloques no quedaría nada que llenar.
    if (!blocks.length && (noteFormat ?? factory.noteFormat) === "none")
      throw new AttentionSchemaHttpError("Este tipo de atención necesita al menos un bloque.", 400);
    const duration = input.durationMinutes ?? null;
    if (duration !== null && (!Number.isInteger(duration) || duration < 5 || duration > 480))
      throw new AttentionSchemaHttpError("La duración debe estar entre 5 y 480 minutos.", 400);

    const result = await prisma.$transaction(async (tx) => {
      const row = await tx.attentionSchema.findUnique({ where: { clinicId_typeKey: { clinicId: actor.clinicId, typeKey: key } } });
      const currentVersion = row?.version ?? 0;
      if (input.baseVersion !== currentVersion)
        throw new AttentionSchemaHttpError("Otra persona guardó cambios en esta ficha. Recarga para ver la última versión.", 409);
      const previous = row?.active ? asBlocks(row.blocks) : factory.blocks;
      const d = diffSchemas(previous, blocks);
      const reordered = canonical(previous) !== canonical(blocks);
      const extra: string[] = [];
      const prevNote = (row?.active ? asNote(row.noteFormat) : null) ?? factory.noteFormat;
      if (noteFormat && noteFormat !== prevNote) extra.push(`nota ${noteFormat.toUpperCase()}`);
      const prevDuration = (row?.active ? row.durationMinutes : null) ?? factory.durationMinutes;
      if (duration && duration !== prevDuration) extra.push(`${duration} min`);
      if (!reordered && !extra.length) throw new AttentionSchemaHttpError("No hay cambios para guardar.", 400);
      const base = diffSummary(d, reordered);
      const joined = d.added.length || d.removed.length || d.changed.length || !extra.length ? [base, ...extra].join("; ") : extra.join("; ");
      const summary = joined.charAt(0).toUpperCase() + joined.slice(1);
      const version = currentVersion + 1;
      const data = { version, active: true, blocks: blocks as never, noteFormat, durationMinutes: duration, updatedById: actor.userId };
      const saved = row
        ? await tx.attentionSchema.update({ where: { id: row.id }, data })
        : await tx.attentionSchema.create({ data: { clinicId: actor.clinicId, typeKey: key, ...data } });
      await tx.attentionSchemaVersion.create({
        data: { schemaId: saved.id, version, active: true, blocks: blocks as never, noteFormat, durationMinutes: duration, summary, createdById: actor.userId },
      });
      return { version, summary };
    });

    await AuditService.record({
      clinicId: actor.clinicId,
      actorId: actor.userId,
      module: "configuracion",
      action: "attention_schema_saved",
      entityType: "attention_type",
      entityId: key,
      summary: `Ajustó la ficha «${SPECIALTY_LABEL[factory.specialty]} · ${factory.name}» (versión ${result.version}): ${result.summary}`,
    });
    return this.get(actor.clinicId, key);
  },

  /** Vuelve a la ficha de fábrica: deja una versión más en el historial y desactiva el ajuste de la sede. */
  async reset(actor: Actor, key: string, baseVersion: number) {
    const factory = factoryOf(key);
    const version = await prisma.$transaction(async (tx) => {
      const row = await tx.attentionSchema.findUnique({ where: { clinicId_typeKey: { clinicId: actor.clinicId, typeKey: key } } });
      if (!row?.active) throw new AttentionSchemaHttpError("Esta ficha ya es la de fábrica.", 400);
      if (row.version !== baseVersion)
        throw new AttentionSchemaHttpError("Otra persona guardó cambios en esta ficha. Recarga para ver la última versión.", 409);
      const next = row.version + 1;
      await tx.attentionSchema.update({ where: { id: row.id }, data: { version: next, active: false, updatedById: actor.userId } });
      await tx.attentionSchemaVersion.create({
        data: {
          schemaId: row.id,
          version: next,
          active: false,
          blocks: factory.blocks as never,
          summary: "Volvió a la ficha original",
          createdById: actor.userId,
        },
      });
      return next;
    });
    await AuditService.record({
      clinicId: actor.clinicId,
      actorId: actor.userId,
      module: "configuracion",
      action: "attention_schema_reset",
      entityType: "attention_type",
      entityId: key,
      summary: `Volvió a la ficha original «${SPECIALTY_LABEL[factory.specialty]} · ${factory.name}» (versión ${version})`,
    });
    return this.get(actor.clinicId, key);
  },
};
