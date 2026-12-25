/**
 * XC13 · Esquema de campos por sede: administración ajusta los bloques y campos de un tipo de atención de fábrica
 * sin programar. Aquí, sin base de datos: la validación del esquema que llega del navegador, los ids de los campos
 * nuevos, cómo se aplica a la definición de fábrica y el resumen de cambios entre versiones.
 */
import type { AttentionBlock, AttentionField, AttentionFieldKind, AttentionTypeDef, NoteFormat } from "./attentionTypes";

export class AttentionSchemaError extends Error {}

export const SCHEMA_LIMITS = { blocks: 12, fieldsPerBlock: 30, fields: 120, options: 20, scaleSpan: 20 } as const;

export const FIELD_KINDS: AttentionFieldKind[] = [
  "text",
  "longtext",
  "number",
  "checkbox",
  "list",
  "scale",
  "checklist",
  "date",
  "chips",
  "mealtimes",
  "portions",
  "facemap",
  "odontogram",
];

/** Prefijos de los campos de fábrica (y de los ya creados por la sede): conservan su id para seguir mostrando el valor anterior. */
const KNOWN_PREFIX = /^(c|s|pain|body|kine|nutri|psi|mat|to|dermo|exams|odo|fono|enf|soc)\./;
const ID = /^[a-z0-9._-]{1,80}$/i;
const BLOCK_ID = /^[a-z0-9_-]{1,40}$/i;

/** Id de un campo: los conocidos se mantienen; uno nuevo queda como `s.<tipo>.<id>` para no chocar con otros tipos. */
export function schemaFieldId(typeKey: string, rawId: string): string {
  const id = rawId.trim();
  if (KNOWN_PREFIX.test(id)) return id;
  const slug = typeKey.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  const clean = id.replace(/[^a-z0-9_-]+/gi, "").slice(0, 40) || "campo";
  return `s.${slug}.${clean}`;
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

type Ctx = { typeKey: string; steps?: string[] };

/**
 * Revisa y limpia los bloques que manda el navegador. Lanza `AttentionSchemaError` con un mensaje para mostrar.
 * Reglas: hasta 12 bloques, 30 campos por bloque y 120 en total; ids únicos en todo el tipo; listas con al menos
 * dos opciones distintas; escalas con mínimo menor que máximo; «mostrar si» solo hacia un campo anterior y, si ese
 * campo es una lista, con una de sus opciones; en tipos con pasos, cada bloque de la evaluación en un paso que exista.
 */
export function validateAttentionBlocks(raw: unknown, ctx: Ctx): AttentionBlock[] {
  if (!Array.isArray(raw)) throw new AttentionSchemaError("El esquema no es válido.");
  if (raw.length > SCHEMA_LIMITS.blocks) throw new AttentionSchemaError(`Máximo ${SCHEMA_LIMITS.blocks} bloques.`);
  const blockIds = new Set<string>();
  const seen = new Map<string, AttentionField>();
  const out: AttentionBlock[] = [];
  let total = 0;

  raw.forEach((rawBlock, b) => {
    if (!rawBlock || typeof rawBlock !== "object") throw new AttentionSchemaError(`El bloque ${b + 1} no es válido.`);
    const rb = rawBlock as Record<string, unknown>;
    const title = text(rb.title, 60);
    if (!title) throw new AttentionSchemaError(`El bloque ${b + 1} necesita un título.`);
    const id = text(rb.id, 40) || `b${b + 1}`;
    if (!BLOCK_ID.test(id)) throw new AttentionSchemaError(`El bloque «${title}» tiene un id no válido.`);
    if (blockIds.has(id)) throw new AttentionSchemaError(`Hay dos bloques con el mismo id (${id}).`);
    blockIds.add(id);

    const block: AttentionBlock = { id, title, fields: [] };
    const description = text(rb.description, 200);
    if (description) block.description = description;
    if (rb.placement !== undefined && rb.placement !== null) {
      if (rb.placement !== "intake" && rb.placement !== "closure") throw new AttentionSchemaError(`El bloque «${title}» tiene una ubicación no válida.`);
      block.placement = rb.placement;
    }
    // En tipos con pasos, cada bloque de la evaluación va en un paso que exista (los de antecedentes o cierre, no).
    const step = text(rb.step, 40);
    if (ctx.steps?.length && !block.placement) {
      if (!step || !ctx.steps.includes(step)) throw new AttentionSchemaError(`Elige en qué paso va el bloque «${title}».`);
      block.step = step;
    } else if (step) {
      if (!ctx.steps?.includes(step)) throw new AttentionSchemaError(`El bloque «${title}» está en un paso que no existe.`);
      block.step = step;
    }

    const rawFields = Array.isArray(rb.fields) ? rb.fields : [];
    if (!rawFields.length) throw new AttentionSchemaError(`El bloque «${title}» necesita al menos un campo.`);
    if (rawFields.length > SCHEMA_LIMITS.fieldsPerBlock)
      throw new AttentionSchemaError(`Máximo ${SCHEMA_LIMITS.fieldsPerBlock} campos por bloque («${title}»).`);
    total += rawFields.length;
    if (total > SCHEMA_LIMITS.fields) throw new AttentionSchemaError(`Máximo ${SCHEMA_LIMITS.fields} campos en el tipo de atención.`);

    for (const rawField of rawFields) {
      if (!rawField || typeof rawField !== "object") throw new AttentionSchemaError(`Un campo de «${title}» no es válido.`);
      const field = validateField(rawField as Record<string, unknown>, ctx, title, seen);
      seen.set(field.id, field);
      block.fields.push(field);
    }

    // El texto de ejemplo (p. ej. la minuta) solo se conserva si todos sus campos siguen en el bloque.
    const ex = rb.example as { label?: unknown; values?: unknown } | undefined;
    if (ex && typeof ex === "object" && ex.values && typeof ex.values === "object") {
      const values = ex.values as Record<string, unknown>;
      const ids = new Set(block.fields.map((f) => f.id));
      const keys = Object.keys(values);
      if (keys.length && keys.every((k) => ids.has(k) && typeof values[k] === "string")) {
        block.example = { label: text(ex.label, 80) || "Usar ejemplo", values: Object.fromEntries(keys.map((k) => [k, String(values[k]).slice(0, 2000)])) };
      }
    }
    out.push(block);
  });
  return out;
}

function validateField(rf: Record<string, unknown>, ctx: Ctx, blockTitle: string, seen: Map<string, AttentionField>): AttentionField {
  const label = text(rf.label, 80);
  if (!label) throw new AttentionSchemaError(`Un campo de «${blockTitle}» no tiene nombre.`);
  const rawId = text(rf.id, 80);
  if (!rawId) throw new AttentionSchemaError(`El campo «${label}» no tiene id.`);
  const id = schemaFieldId(ctx.typeKey, rawId);
  if (!ID.test(id)) throw new AttentionSchemaError(`El campo «${label}» tiene un id no válido.`);
  if (seen.has(id)) throw new AttentionSchemaError(`El campo «${label}» está repetido en el tipo de atención.`);
  const kind = rf.kind as AttentionFieldKind;
  if (!FIELD_KINDS.includes(kind)) throw new AttentionSchemaError(`El campo «${label}» tiene un tipo no válido.`);

  const field: AttentionField = { id, label, kind };
  if (kind === "list" || kind === "checklist" || kind === "chips") {
    const options = Array.isArray(rf.options) ? rf.options.map((o) => text(o, 60)).filter(Boolean) : [];
    const unique = Array.from(new Set(options));
    if (unique.length !== options.length) throw new AttentionSchemaError(`El campo «${label}» tiene opciones repetidas.`);
    if (unique.length > SCHEMA_LIMITS.options) throw new AttentionSchemaError(`El campo «${label}» admite hasta ${SCHEMA_LIMITS.options} opciones.`);
    if (kind !== "chips" && unique.length < 2) throw new AttentionSchemaError(`La lista «${label}» necesita al menos dos opciones.`);
    if (unique.length || Array.isArray(rf.options)) field.options = unique;
  }
  if (kind === "scale") {
    const min = num(rf.min) ?? 0;
    const max = num(rf.max) ?? 10;
    if (!Number.isInteger(min) || !Number.isInteger(max) || min >= max)
      throw new AttentionSchemaError(`La escala «${label}» necesita un mínimo menor que el máximo (números enteros).`);
    if (max - min > SCHEMA_LIMITS.scaleSpan) throw new AttentionSchemaError(`La escala «${label}» puede tener hasta ${SCHEMA_LIMITS.scaleSpan} pasos.`);
    field.min = min;
    field.max = max;
  }
  if (kind === "number") {
    const min = num(rf.min);
    const max = num(rf.max);
    const step = num(rf.step);
    if (min !== undefined && max !== undefined && min >= max) throw new AttentionSchemaError(`El número «${label}» necesita un mínimo menor que el máximo.`);
    if (step !== undefined && step <= 0) throw new AttentionSchemaError(`El número «${label}» necesita un paso mayor que cero.`);
    if (min !== undefined) field.min = min;
    if (max !== undefined) field.max = max;
    if (step !== undefined) field.step = step;
    const unit = text(rf.unit, 12);
    if (unit) field.unit = unit;
  }
  const placeholder = text(rf.placeholder, 200);
  if (placeholder) field.placeholder = placeholder;
  const help = text(rf.help, 200);
  if (help) field.help = help;
  if (rf.carry === true) field.carry = true;
  if (rf.more === true) field.more = true;
  if (rf.fresh === true) field.fresh = true;
  if (rf.width === "full" || rf.width === "half") field.width = rf.width;

  if (rf.showIf !== undefined && rf.showIf !== null) {
    const si = rf.showIf as { id?: unknown; value?: unknown };
    const targetId = schemaFieldId(ctx.typeKey, text(si.id, 80));
    // Puede depender de una respuesta o de varias («Moderado» o «Alto»).
    const values = (Array.isArray(si.value) ? si.value : [si.value]).map((v) => text(v, 60)).filter(Boolean);
    const target = seen.get(targetId);
    if (!target) throw new AttentionSchemaError(`«${label}» solo puede depender de un campo que esté antes.`);
    if (!values.length) throw new AttentionSchemaError(`Falta el valor del que depende «${label}».`);
    const unknown = target.kind === "list" || target.kind === "checklist" ? values.find((v) => !(target.options ?? []).includes(v)) : undefined;
    if (unknown) throw new AttentionSchemaError(`«${unknown}» no es una opción de «${target.label}».`);
    field.showIf = { id: targetId, value: values.length > 1 ? values : values[0] };
  }
  return field;
}

export type SchemaOverride = { version: number; blocks: AttentionBlock[]; noteFormat?: NoteFormat | null; durationMinutes?: number | null };

/** Definición que ve el profesional: la de fábrica con los bloques (y, si se cambiaron, nota y duración) de la sede. */
export function applySchema(def: AttentionTypeDef, override: SchemaOverride | null | undefined): AttentionTypeDef {
  if (!override) return def;
  return {
    ...def,
    blocks: override.blocks,
    noteFormat: override.noteFormat ?? def.noteFormat,
    durationMinutes: override.durationMinutes ?? def.durationMinutes,
    version: override.version,
  };
}

/**
 * Texto comparable de un valor con las claves ordenadas: lo que vuelve de la base (JSONB) trae las claves en otro
 * orden, y sin esto un esquema igual se vería como cambiado.
 */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** Resumen de cambios entre dos versiones, por nombre de campo, para el historial. */
export function diffSchemas(prev: AttentionBlock[], next: AttentionBlock[]) {
  const map = (blocks: AttentionBlock[]) => new Map(blocks.flatMap((b) => b.fields.map((f) => [f.id, f] as const)));
  const a = map(prev);
  const z = map(next);
  const added = Array.from(z.values())
    .filter((f) => !a.has(f.id))
    .map((f) => f.label);
  const removed = Array.from(a.values())
    .filter((f) => !z.has(f.id))
    .map((f) => f.label);
  const changed = Array.from(z.values())
    .filter((f) => a.has(f.id) && canonical(a.get(f.id)) !== canonical(f))
    .map((f) => f.label);
  return { added, removed, changed };
}

export function diffSummary(d: ReturnType<typeof diffSchemas>, blocksChanged = false) {
  const parts: string[] = [];
  if (d.added.length) parts.push(`agrega ${d.added.slice(0, 3).join(", ")}${d.added.length > 3 ? ` y ${d.added.length - 3} más` : ""}`);
  if (d.removed.length) parts.push(`quita ${d.removed.slice(0, 3).join(", ")}${d.removed.length > 3 ? ` y ${d.removed.length - 3} más` : ""}`);
  if (d.changed.length) parts.push(`cambia ${d.changed.slice(0, 3).join(", ")}${d.changed.length > 3 ? ` y ${d.changed.length - 3} más` : ""}`);
  if (!parts.length) return blocksChanged ? "Reordena bloques o campos" : "Sin cambios en los campos";
  const s = parts.join("; ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
