// Ley 21.719 · Exportación de datos del paciente.
// - Unitarias (sin base): limpieza de valores, nombre del archivo y que toda tabla con patientId esté en la exportación.
// - Contra la base (si responde): ZIP de un paciente de la semilla con lo clínico descifrado y sin credenciales.
// Ejecutar: npm run test:patient-export
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { exportFileName, isSecretKey, sanitizeForExport, UNREADABLE } from "../src/server/patients/patientExportFormat";
import { EXPORT_SECTIONS, buildPatientExport } from "../src/server/patients/PatientDataExport";
import { prisma } from "../src/lib/prisma";

after(async () => {
  await prisma.$disconnect().catch(() => undefined);
});

const fakeDecrypt = (v: string) => {
  if (v === "enc:v2:roto") throw new Error("bad");
  return `claro(${v.slice(4)})`;
};

test("sanitizeForExport: descifra en cualquier nivel, quita credenciales y normaliza tipos", () => {
  const out = sanitizeForExport(
    {
      note: "enc:abc",
      plain: "hola",
      nested: { list: ["enc:x", 3, true, null], passwordHash: "$2b$", tokenHash: "t", resetToken: "r", pinHash: "p" },
      at: new Date("2026-12-12T10:00:00Z"),
      big: BigInt(42),
      bin: new Uint8Array([1, 2]),
      broken: "enc:v2:roto",
    },
    fakeDecrypt,
  ) as Record<string, unknown>;
  assert.equal(out.note, "claro(abc)");
  assert.equal(out.plain, "hola");
  assert.deepEqual(out.nested, { list: ["claro(x)", 3, true, null] });
  assert.equal(out.at, "2026-12-12T10:00:00.000Z");
  assert.equal(out.big, "42");
  assert.equal(out.bin, "[binario omitido]");
  assert.equal(out.broken, UNREADABLE);
  const json = sanitizeForExport("enc:json", () => '{"alergias":["penicilina"],"token":"x"}');
  assert.deepEqual(json, { alergias: ["penicilina"] }, "un JSON cifrado sale como estructura y sin credenciales");
});

test("isSecretKey: credenciales sí, datos clínicos no", () => {
  for (const k of ["passwordHash", "tokenHash", "token", "clientSecret", "pinHash", "password"]) assert.ok(isSecretKey(k), k);
  for (const k of ["signature", "diagnosis", "notes", "tokenizedAt"]) assert.ok(!isSecretKey(k), k);
});

test("exportFileName: sin tildes ni espacios y con la fecha", () => {
  assert.equal(exportFileName({ firstName: "José Ñuñez", lastName: "Pérez" }, new Date("2026-12-12T12:00:00Z")), "datos-jose-nunez-perez-2026-12-12.zip");
  assert.equal(exportFileName({ firstName: "A", lastName: "B" }, new Date("2026-12-13T02:00:00Z")), "datos-a-b-2026-12-12.zip", "de noche usa la fecha de Chile");
});

test("toda tabla con patientId del esquema está en la exportación", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const models = new Set<string>();
  let current: string | null = null;
  for (const line of schema.split(/\r?\n/)) {
    const m = /^model (\w+) \{/.exec(line);
    if (m) current = m[1];
    else if (line.startsWith("}")) current = null;
    else if (current && /^\s+patientId\s+String/.test(line)) models.add(current);
  }
  const exported = new Set<string>(EXPORT_SECTIONS.map((s) => s.model));
  const missing = Array.from(models).filter((m) => !exported.has(m));
  assert.deepEqual(missing, [], `Faltan en EXPORT_SECTIONS: ${missing.join(", ")}`);
  const files = EXPORT_SECTIONS.map((s) => s.file);
  assert.equal(new Set(files).size, files.length, "nombres de archivo repetidos");
});

test("contra la base: ZIP con LEEME, paciente y secciones, lo clínico descifrado y sin credenciales", async (t) => {
  let patient: { id: string; clinicId: string } | null = null;
  try {
    patient = await prisma.patient.findFirst({ select: { id: true, clinicId: true }, orderBy: { createdAt: "asc" } });
  } catch {
    return t.skip("sin base de datos");
  }
  if (!patient) return t.skip("la base no tiene pacientes");
  const { encryptField } = await import("../src/server/security/fieldCrypto");
  const existing = await prisma.patientBackground.findUnique({ where: { patientId: patient.id } });
  const marker = `alergia-prueba-${Date.now()}`;
  if (!existing) {
    await prisma.patientBackground.create({
      data: { clinicId: patient.clinicId, patientId: patient.id, data: encryptField(JSON.stringify({ alergias: [marker] })), updatedById: "test" },
    });
  }
  try {
    const result = await buildPatientExport({ clinicId: patient.clinicId, patientId: patient.id, userId: "prueba", exportedBy: "Prueba" });
    const files = unzipSync(result.zip);
    assert.ok(files["LEEME.txt"]);
    assert.ok(files["paciente.json"]);
    for (const s of EXPORT_SECTIONS) assert.ok(files[s.file], s.file);
    const all = Object.values(files).map((f) => strFromU8(f)).join("\n");
    assert.ok(!/"enc:v[12]:/.test(all), "quedó un texto cifrado sin descifrar");
    assert.ok(!/passwordHash|tokenHash|clinicalPinHash/.test(all), "salió una credencial");
    if (!existing) {
      const background = JSON.parse(strFromU8(files["antecedentes.json"])) as Array<{ data: { alergias: string[] } }>;
      assert.deepEqual(background[0].data.alergias, [marker], "los antecedentes salen descifrados y como estructura");
    }
    // Otra sede no puede exportarlo.
    await assert.rejects(buildPatientExport({ clinicId: "otra-sede", patientId: patient.id, userId: "prueba", exportedBy: "Prueba" }), /no encontrado/i);
  } finally {
    if (!existing) await prisma.patientBackground.deleteMany({ where: { patientId: patient.id, updatedById: "test" } });
  }
});
