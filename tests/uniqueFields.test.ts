// Qué dato se repitió al guardar (P2002). Sin base: así GitHub avisa si Prisma vuelve a cambiar cómo lo informa.
import assert from "node:assert/strict";
import test from "node:test";
import { uniqueFields } from "../src/lib/uniqueFields";

const repeated = (cause: unknown) => ({ code: "P2002", meta: { modelName: "User", driverAdapterError: { cause } } });

test("Prisma 7.10 o más nuevo: los campos salen del nombre del índice", () => {
  assert.deepEqual(uniqueFields(repeated({ table: "User", constraint: { index: "User_email_key" } })), ["email"]);
  assert.deepEqual(uniqueFields(repeated({ table: "DoctorProfile", constraint: { index: "DoctorProfile_rutNormalized_key" } })), ["rutNormalized"]);
  assert.deepEqual(uniqueFields(repeated({ table: "Treatment", constraint: { index: "Treatment_clinicId_name_key" } })), ["clinicId", "name"]);
  assert.deepEqual(uniqueFields(repeated({ table: "Treatment", constraint: { index: "Treatment_pkey" } })), ["id"]);
  assert.deepEqual(uniqueFields(repeated({ constraint: { index: "User_email_key" } })), ["email"], "sin el nombre de la tabla");
});

test("Prisma anterior: los campos vienen directo, a veces con comillas", () => {
  assert.deepEqual(uniqueFields(repeated({ constraint: { fields: ['"clinicId"', "name"] } })), ["clinicId", "name"]);
  assert.deepEqual(uniqueFields({ code: "P2002", meta: { target: ["email"] } }), ["email"]);
});

test("otro error, o uno sin detalle, no inventa campos", () => {
  assert.deepEqual(uniqueFields({ code: "P2003", meta: { target: ["email"] } }), []);
  assert.deepEqual(uniqueFields(repeated({ constraint: undefined })), []);
  assert.deepEqual(uniqueFields(new Error("se cortó")), []);
  assert.deepEqual(uniqueFields(null), []);
});
