// Quitar a un paciente nunca deja recetas, documentos ni pagos sin dueño (con base).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { PatientsService } from "../src/server/patients/PatientsService";

const CLINIC = "seed_cm_clinic_centro";
const made: string[] = [];

async function newPatient() {
  const run = `T${randomUUID().slice(0, 8)}`;
  const p = await prisma.patient.create({ data: { clinicId: CLINIC, firstName: "Prueba", lastName: "Quitar", run, runNormalized: run } });
  made.push(p.id);
  return p;
}

after(async () => {
  await prisma.patientBackground.deleteMany({ where: { patientId: { in: made } } });
  await prisma.prescription.deleteMany({ where: { patientId: { in: made } } });
  await prisma.patient.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
});

test("sin nada registrado se elimina de verdad", async () => {
  const p = await newPatient();
  const r = await PatientsService.remove(p.id, CLINIC);
  assert.equal(r.softDeleted, false);
  assert.equal(await prisma.patient.count({ where: { id: p.id } }), 0);
});

const PAPERS: Array<[string, (patientId: string) => Promise<unknown>]> = [
  ["antecedentes", (patientId) => prisma.patientBackground.create({ data: { clinicId: CLINIC, patientId, data: "prueba", updatedById: "prueba" } })],
  ["una receta", (patientId) => prisma.prescription.create({ data: { clinicId: CLINIC, patientId, number: 900_000 + Math.floor(Math.random() * 99_999), doctorId: "prueba", items: "prueba", createdById: "prueba" } })],
];
for (const [name, add] of PAPERS) {
  test(`sin citas pero con ${name}: sale de la lista y no se borra`, async () => {
    const p = await newPatient();
    await add(p.id);
    const r = await PatientsService.remove(p.id, CLINIC);
    assert.equal(r.softDeleted, true);
    const kept = await prisma.patient.findUnique({ where: { id: p.id }, select: { isActive: true } });
    assert.equal(kept?.isActive, false);
  });
}
