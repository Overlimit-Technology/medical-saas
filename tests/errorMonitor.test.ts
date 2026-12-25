// P1 #9 · Monitoreo de errores.
// - Unitarias: limpieza (sin datos de pacientes), clasificación, huella y respuesta de apiError.
// - Contra la base (si responde): agrupa repeticiones y reabre un error resuelto.
// Ejecutar: npm run test:monitor
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { classifyUnexpected, errorFingerprint, errorSummary, scrubStack, scrubText } from "../src/server/monitoring/scrub";
import { buildErrorRecord, listErrorEvents, reportError, setErrorResolved } from "../src/server/monitoring/errorMonitor";
import { apiError } from "../src/server/http/apiError";
import { prisma } from "../src/lib/prisma";

after(async () => {
  // apiError registra el TypeError de su prueba: se borra para no dejar basura en la base local.
  await prisma.errorEvent.deleteMany({ where: { route: "No se pudo guardar." } }).catch(() => undefined);
  await prisma.$disconnect().catch(() => undefined);
});

test("scrubText: borra RUT, correos, teléfonos, ids, números largos y textos entre comillas", () => {
  const out = scrubText(
    'Paciente 12.345.678-5 (ana.perez@mail.cl, +56 9 8765 4321) id cmxj6c8w40000qgnpw0ictvjv uuid 123e4567-e89b-12d3-a456-426614174000 folio 1234567 nombre "Ana Pérez" en https://x.cl/a?rut=1',
  );
  for (const leak of ["12.345.678-5", "ana.perez", "8765", "cmxj6c8w", "123e4567", "1234567", "Ana Pérez", "rut=1"]) assert.ok(!out.includes(leak), `${leak} en «${out}»`);
  assert.ok(out.includes("[rut]") && out.includes("[correo]") && out.includes(":id"));
  assert.equal(scrubText("x".repeat(500)).length, 300);
});

test("scrubStack: primeras líneas y sin rutas del disco", () => {
  const stack = [
    "TypeError: boom",
    "    at handler (C:\\Users\\alguien\\proyecto\\src\\app\\api\\x\\route.ts:10:5)",
    "    at run (/home/alguien/app/node_modules/next/dist/server.js:1:1)",
    "    at Ficha (webpack-internal:///(app-pages-browser)/./src/presentation/Ficha.tsx:3:1)",
    "    at t (C:/Users/alguien/x/tests/a.test.ts:1:1)",
  ].join("\n");
  const out = scrubStack(stack)!;
  assert.ok(!out.includes("alguien"), out);
  assert.ok(out.includes("(src/app/api/x/route.ts:10:5)"), out);
  assert.ok(out.includes("(src/presentation/Ficha.tsx:3:1)"), out);
  assert.ok(out.includes("(tests/a.test.ts:1:1)"), out);
  assert.equal(out.split("\n").length, 4);
});

test("classifyUnexpected: lo de negocio pasa, lo del programa se registra, P2002 y P2025 tienen su código", () => {
  assert.equal(classifyUnexpected(new Error("La cita ya fue cobrada.")), null);
  assert.deepEqual(classifyUnexpected(new TypeError("x is undefined")), { report: true, status: 500 });
  const known = Object.assign(new Error("Unique constraint failed"), { name: "PrismaClientKnownRequestError", code: "P2002" });
  assert.equal(classifyUnexpected(known)?.status, 409);
  const missing = Object.assign(new Error("not found"), { name: "PrismaClientKnownRequestError", code: "P2025" });
  assert.equal(classifyUnexpected(missing)?.status, 404);
  const validation = Object.assign(new Error("Invalid `prisma.patient.create()` invocation:\n{ firstName: \"Ana\" }\nArgument `run` is missing."), { name: "PrismaClientValidationError" });
  assert.deepEqual(classifyUnexpected(validation), { report: true, status: 500 });
  const summary = errorSummary(validation);
  assert.ok(!summary.message.includes("Ana"), summary.message);
  assert.ok(summary.message.includes("prisma.patient.create()"), summary.message);
});

test("errorFingerprint: agrupa el mismo error aunque cambien los números", () => {
  const a = errorFingerprint({ source: "api", name: "TypeError", message: "fila 12 falló", route: "/api/x" });
  const b = errorFingerprint({ source: "api", name: "TypeError", message: "fila 99 falló", route: "/api/x" });
  const c = errorFingerprint({ source: "api", name: "TypeError", message: "fila 12 falló", route: "/api/y" });
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test("apiError: un TypeError responde 500 genérico, sin el texto técnico", async () => {
  const res = await apiError(new TypeError("Cannot read properties of undefined (reading 'rut')"), "No se pudo guardar.");
  assert.equal(res.status, 500);
  const body = await res.json();
  assert.ok(!String(body.error).includes("Cannot read"), body.error);
  const business = await apiError(new Error("La cita ya fue cobrada."), "x");
  assert.equal(business.status, 400);
  assert.equal((await business.json()).error, "La cita ya fue cobrada.");
});

test("contra la base: agrupa repeticiones y reabre un error resuelto", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "ErrorEvent" LIMIT 1`;
  } catch {
    return t.skip("sin base de datos");
  }
  const route = `/prueba/${Date.now()}`;
  const err = new TypeError("prueba de monitoreo 12.345.678-5");
  await reportError(err, { source: "server", route });
  await reportError(err, { source: "server", route });
  const fingerprint = buildErrorRecord(err, { source: "server", route }).fingerprint;
  let row = await prisma.errorEvent.findUnique({ where: { fingerprint } });
  assert.ok(row);
  assert.equal(row!.count, 2);
  assert.ok(!row!.message.includes("12.345.678-5"));
  assert.ok(await setErrorResolved(row!.id, true));
  await reportError(err, { source: "server", route });
  row = await prisma.errorEvent.findUnique({ where: { fingerprint } });
  assert.equal(row!.count, 3);
  assert.equal(row!.resolvedAt, null, "volvió a pasar: se reabre");
  assert.ok((await listErrorEvents()).some((e) => e.id === row!.id));
  await prisma.errorEvent.delete({ where: { fingerprint } });
});
