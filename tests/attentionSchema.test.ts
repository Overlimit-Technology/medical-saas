// XC13: fichas por especialidad. Unitarias de la validación del esquema de campos (todo el catálogo de fábrica pasa
// sin cambios, ids de campos nuevos, errores), cómo se aplica a la definición, el resumen de cambios y las
// especialidades nuevas; contra la base (MediGest Centro): guardar versiones, rechazar una versión vieja, verlo en
// las tarjetas del profesional y volver a la de fábrica. Borra lo creado al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { DEFAULT_ATTENTION_TYPES, LEGACY_SPECIALTY, findDefaultType, specialtyFor, type AttentionBlock } from "../src/lib/clinical/attentionTypes";
import {
  AttentionSchemaError,
  applySchema,
  canonical,
  diffSchemas,
  diffSummary,
  schemaFieldId,
  validateAttentionBlocks,
} from "../src/lib/clinical/attentionSchema";

const CENTRO = "seed_cm_clinic_centro";
const ADMIN = "seed_cm_usr_admin";
let dbOk = false;

const ctxOf = (key: string) => {
  const def = findDefaultType(key)!;
  return { typeKey: key, steps: def.steps?.map((s) => s.id) };
};
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

test("todo el catálogo de fábrica pasa la validación sin cambios", () => {
  for (const def of DEFAULT_ATTENTION_TYPES) {
    const out = validateAttentionBlocks(clone(def.blocks), ctxOf(def.key));
    assert.deepEqual(out, def.blocks, `el tipo ${def.key} cambió al validarlo`);
  }
});

test("especialidades nuevas: odontología, fonoaudiología y estética", () => {
  assert.equal(specialtyFor("odontologo"), "odontologia");
  assert.equal(specialtyFor(null, "Cirujano dentista"), "odontologia");
  assert.equal(specialtyFor("fonoaudiologo"), "fonoaudiologia");
  assert.equal(specialtyFor(null, "Fonoaudióloga infantil"), "fonoaudiologia");
  assert.equal(specialtyFor(null, "Terapeuta ocupacional"), "terapia-ocupacional");
  assert.equal(specialtyFor(null, "Medicina estética"), "dermo");
  for (const s of ["odontologia", "fonoaudiologia"] as const) {
    const types = DEFAULT_ATTENTION_TYPES.filter((t) => t.specialty === s);
    assert.ok(
      types.some((t) => t.kind === "first"),
      `${s} tiene primera vez`,
    );
    assert.ok(
      types.some((t) => t.kind === "followup"),
      `${s} tiene seguimiento`,
    );
    assert.ok(
      types.some((t) => t.key === `${s}.libre`),
      `${s} tiene atención libre`,
    );
  }
  assert.ok(findDefaultType("dermo.estetica"));
  assert.equal(LEGACY_SPECIALTY.odontologia, "medicina");
  // Los ids de campo son únicos dentro de cada tipo.
  for (const def of DEFAULT_ATTENTION_TYPES) {
    const ids = def.blocks.flatMap((b) => b.fields.map((f) => f.id));
    assert.equal(new Set(ids).size, ids.length, `ids repetidos en ${def.key}`);
  }
});

test("campos nuevos: id propio de la sede y limpieza", () => {
  assert.equal(schemaFieldId("kinesiologia.sesion", "kine.rom"), "kine.rom");
  assert.equal(schemaFieldId("kinesiologia.sesion", "fabc12"), "s.kinesiologia-sesion.fabc12");
  assert.equal(schemaFieldId("kinesiologia.sesion", "s.kinesiologia-sesion.fabc12"), "s.kinesiologia-sesion.fabc12");
  const out = validateAttentionBlocks(
    [
      {
        id: "extra",
        title: "  Datos extra ",
        cualquierCosa: true,
        fields: [
          { id: "f1", label: "Lado", kind: "list", options: ["Derecho", "Izquierdo"], carry: true },
          { id: "f2", label: "Detalle del lado izquierdo", kind: "longtext", showIf: { id: "f1", value: "Izquierdo" }, inventado: 1 },
          { id: "f3", label: "Dolor", kind: "scale", min: 0, max: 10 },
        ],
      },
    ],
    { typeKey: "kinesiologia.sesion" },
  );
  assert.equal(out[0].title, "Datos extra");
  assert.equal(out[0].fields[0].id, "s.kinesiologia-sesion.f1");
  assert.deepEqual(out[0].fields[1].showIf, { id: "s.kinesiologia-sesion.f1", value: "Izquierdo" });
  assert.equal("inventado" in out[0].fields[1], false);
  assert.equal("cualquierCosa" in out[0], false);
});

test("errores de esquema", () => {
  const v = (blocks: unknown, steps?: string[]) => () => validateAttentionBlocks(blocks, { typeKey: "medicina.control", steps });
  const block = (fields: unknown[], extra: Record<string, unknown> = {}) => [{ id: "b", title: "Bloque", fields, ...extra }];
  assert.throws(v("no"), AttentionSchemaError);
  assert.throws(
    v(Array.from({ length: 13 }, (_, i) => ({ id: `b${i}`, title: "x", fields: [{ id: `f${i}`, label: "x", kind: "text" }] }))),
    /Máximo 12 bloques/,
  );
  assert.throws(v([{ id: "b", title: "", fields: [{ id: "f", label: "x", kind: "text" }] }]), /título/);
  assert.throws(v(block([])), /al menos un campo/);
  assert.throws(v(block([{ id: "f", label: "", kind: "text" }])), /no tiene nombre/);
  assert.throws(v(block([{ id: "f", label: "A", kind: "magia" }])), /tipo no válido/);
  assert.throws(
    v(
      block([
        { id: "f", label: "A", kind: "text" },
        { id: "f", label: "B", kind: "text" },
      ]),
    ),
    /repetido/,
  );
  assert.throws(v(block([{ id: "f", label: "A", kind: "list", options: ["Sí"] }])), /al menos dos opciones/);
  assert.throws(v(block([{ id: "f", label: "A", kind: "list", options: ["Sí", "Sí"] }])), /repetidas/);
  assert.throws(v(block([{ id: "f", label: "A", kind: "scale", min: 5, max: 5 }])), /mínimo menor/);
  assert.throws(v(block([{ id: "f", label: "A", kind: "scale", min: 0, max: 100 }])), /hasta 20 pasos/);
  assert.throws(v(block([{ id: "f", label: "A", kind: "number", min: 10, max: 1 }])), /mínimo menor/);
  // «Mostrar si» solo hacia un campo anterior y con una opción que exista.
  assert.throws(
    v(
      block([
        { id: "a", label: "A", kind: "text", showIf: { id: "b", value: "x" } },
        { id: "b", label: "B", kind: "text" },
      ]),
    ),
    /esté antes/,
  );
  assert.throws(
    v(
      block([
        { id: "a", label: "A", kind: "list", options: ["Sí", "No"] },
        { id: "b", label: "B", kind: "text", showIf: { id: "a", value: "Tal vez" } },
      ]),
    ),
    /no es una opción/,
  );
  // En tipos con pasos, cada bloque va en un paso que exista.
  assert.throws(v(block([{ id: "f", label: "A", kind: "text" }]), ["paso1"]), /en qué paso/);
  assert.equal(v(block([{ id: "f", label: "A", kind: "text" }], { step: "paso1" }), ["paso1"])()[0].step, "paso1");
  // Ids repetidos entre bloques también cuentan.
  assert.throws(
    v([
      { id: "b1", title: "Uno", fields: [{ id: "kine.rom", label: "A", kind: "text" }] },
      { id: "b2", title: "Dos", fields: [{ id: "kine.rom", label: "B", kind: "text" }] },
    ]),
    /repetido/,
  );
});

test("aplicar el esquema y resumir cambios", () => {
  const def = findDefaultType("kinesiologia.sesion")!;
  assert.equal(applySchema(def, null), def);
  const blocks: AttentionBlock[] = [{ id: "x", title: "Nuevo", fields: [{ id: "s.k.f", label: "Nuevo campo", kind: "text" }] }];
  const applied = applySchema(def, { version: 3, blocks, noteFormat: "free", durationMinutes: 50 });
  assert.equal(applied.version, 3);
  assert.equal(applied.blocks, blocks);
  assert.equal(applied.noteFormat, "free");
  assert.equal(applied.durationMinutes, 50);
  assert.equal(applied.key, def.key);
  assert.equal(applySchema(def, { version: 2, blocks }).noteFormat, def.noteFormat);

  const before = clone(def.blocks);
  const after = clone(def.blocks);
  after[0].fields[0].label = "Dolor de hoy";
  after[0].fields.push({ id: "s.k.nuevo", label: "Adherencia", kind: "scale", min: 0, max: 10 });
  const removed = after[0].fields.splice(1, 1)[0];
  const d = diffSchemas(before, after);
  assert.deepEqual(d.added, ["Adherencia"]);
  assert.deepEqual(d.removed, [removed.label]);
  assert.deepEqual(d.changed, ["Dolor de hoy"]);
  assert.match(diffSummary(d), /^Agrega Adherencia; quita .+; cambia Dolor de hoy$/);
  assert.equal(diffSummary({ added: [], removed: [], changed: [] }, true), "Reordena bloques o campos");
  // El orden de las claves (la base lo cambia) no cuenta como cambio; el orden de los campos sí.
  assert.equal(canonical({ b: 1, a: [{ y: 2, x: 1 }] }), canonical({ a: [{ x: 1, y: 2 }], b: 1 }));
  assert.notEqual(canonical([1, 2]), canonical([2, 1]));
  const shuffled = before.map((b) => ({
    fields: b.fields.map((f) => Object.fromEntries(Object.entries(f).reverse())),
    title: b.title,
    id: b.id,
  })) as AttentionBlock[];
  assert.deepEqual(diffSchemas(before, shuffled), { added: [], removed: [], changed: [] });
});

before(async () => {
  dbOk = await prisma.$queryRaw`SELECT 1`
    .then(() => prisma.attentionSchema.count())
    .then(() => true)
    .catch(() => false);
});

after(async () => {
  if (dbOk) await prisma.attentionSchema.deleteMany({ where: { clinicId: CENTRO, typeKey: "kinesiologia.sesion" } });
  await prisma.$disconnect();
});

test("integración: versiones, conflicto, tarjetas del profesional y volver a fábrica", async (t) => {
  if (!dbOk) return t.skip("sin base de datos o sin la migración aplicada");
  const { AttentionSchemasService } = await import("../src/server/clinical/AttentionSchemasService");
  const { AttentionTypesService } = await import("../src/server/clinical/AttentionTypesService");
  const key = "kinesiologia.sesion";
  await prisma.attentionSchema.deleteMany({ where: { clinicId: CENTRO, typeKey: key } });
  const actor = { clinicId: CENTRO, userId: ADMIN };
  const def = findDefaultType(key)!;
  const blocks = clone(def.blocks);
  blocks[0].fields.push({ id: "adh", label: "Adherencia a ejercicios", kind: "scale", min: 0, max: 10 });

  const v1 = await AttentionSchemasService.save(actor, key, { blocks, baseVersion: 0 });
  assert.equal(v1.version, 1);
  assert.equal(v1.customized, true);
  assert.ok(v1.current.blocks[0].fields.some((f) => f.id === "s.kinesiologia-sesion.adh"));
  assert.match(v1.versions[0].summary, /Agrega Adherencia/);

  // Con la versión vieja abierta no se pisa el cambio de otra persona.
  await assert.rejects(
    () => AttentionSchemasService.save(actor, key, { blocks, baseVersion: 0 }),
    (e: unknown) => (e as { status?: number }).status === 409,
  );
  // Sin cambios no crea versión.
  await assert.rejects(() => AttentionSchemasService.save(actor, key, { blocks: v1.current.blocks, baseVersion: 1 }), /No hay cambios/);

  const resolved = await AttentionTypesService.resolve({ clinicId: CENTRO, userId: ADMIN, key });
  assert.equal(resolved?.version, 1);
  assert.ok(resolved?.blocks[0].fields.some((f) => f.id === "s.kinesiologia-sesion.adh"));
  const list = await AttentionTypesService.listFor({ clinicId: CENTRO, userId: ADMIN, specialty: "kinesiologia" });
  assert.equal(list.types.find((x) => x.key === key)?.version, 1);
  // Otra sede no ve el ajuste.
  const other = await AttentionTypesService.resolve({ clinicId: "otra-sede", userId: ADMIN, key });
  assert.deepEqual(other?.blocks, def.blocks);

  const reset = await AttentionSchemasService.reset(actor, key, 1);
  assert.equal(reset.customized, false);
  assert.equal(reset.version, 2);
  assert.equal(reset.versions.length, 2);
  assert.deepEqual((await AttentionTypesService.resolve({ clinicId: CENTRO, userId: ADMIN, key }))?.blocks, def.blocks);
  await assert.rejects(() => AttentionSchemasService.reset(actor, key, 2), /ya es la de fábrica/);
  // «Atención libre» no se ajusta.
  await assert.rejects(
    () => AttentionSchemasService.get(CENTRO, "kinesiologia.libre"),
    (e: unknown) => (e as { status?: number }).status === 404,
  );
});
