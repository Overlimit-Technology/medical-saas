// F-009 · Ficha estética facial (sin base).
// Ejecutar: npm run test:ficha-facial
import assert from "node:assert/strict";
import { test } from "node:test";
import { addFacePoint, emptyFaceMap, FACE_MAX_POINTS, faceZoneAt, parseAmount, parseFaceMap, serializeFaceMap, summarizeFaceMap } from "../src/lib/clinical/faceMap";

test("zonas según la posición (derecha del paciente = izquierda de la imagen)", () => {
  assert.equal(faceZoneAt(100, 60), "Frente");
  assert.equal(faceZoneAt(100, 88), "Glabela");
  assert.equal(faceZoneAt(40, 105), "Patas de gallo derecha");
  assert.equal(faceZoneAt(160, 105), "Patas de gallo izquierda");
  assert.equal(faceZoneAt(100, 130), "Nariz");
  assert.equal(faceZoneAt(60, 135), "Pómulo derecho");
  assert.equal(faceZoneAt(100, 165), "Labio superior");
  assert.equal(faceZoneAt(100, 180), "Labio inferior");
  assert.equal(faceZoneAt(100, 205), "Mentón");
  assert.equal(faceZoneAt(150, 200), "Mandíbula izquierda");
  assert.equal(faceZoneAt(5, 5), "Otra zona");
});

test("cantidades: unidades, ml con coma e hilos", () => {
  assert.deepEqual(parseAmount("4 U"), { value: 4, unit: "U" });
  assert.deepEqual(parseAmount("0,2 ml"), { value: 0.2, unit: "ml" });
  assert.deepEqual(parseAmount("1 hilo"), { value: 1, unit: "hilos" });
  assert.equal(parseAmount("un poco"), null);
});

test("resumen por producto con totales y zonas", () => {
  let m = emptyFaceMap();
  m = addFacePoint(m, 100, 60, "toxina", "4 U");
  m = addFacePoint(m, 90, 60, "toxina", "4 U");
  m = addFacePoint(m, 100, 88, "toxina", "5 U");
  m = addFacePoint(m, 100, 165, "ah", "0,5 ml");
  m = addFacePoint(m, 100, 180, "ah", "0,3 ml");
  assert.equal(summarizeFaceMap(serializeFaceMap(m)), "Toxina botulínica: 13 U en 3 puntos (frente ×2, glabela)\nÁcido hialurónico: 0,8 ml en 2 puntos (labio superior, labio inferior)");
});

test("sin total si las cantidades no se pueden sumar", () => {
  let m = emptyFaceMap();
  m = addFacePoint(m, 100, 60, "toxina", "4 U");
  m = addFacePoint(m, 100, 62, "toxina", "");
  assert.equal(summarizeFaceMap(serializeFaceMap(m)), "Toxina botulínica: 2 puntos (frente ×2)");
});

test("lectura defensiva: valores raros, límites y numeración", () => {
  assert.deepEqual(parseFaceMap("no json"), { v: 1, points: [] });
  const m = parseFaceMap(JSON.stringify({ points: [{ x: 999, y: -5, p: "veneno", a: "x".repeat(50) }, { x: "a", y: 1 }] }));
  assert.equal(m.points.length, 1);
  assert.deepEqual(m.points[0], { n: 1, x: 200, y: 0, z: "Otra zona", p: "otro", a: "x".repeat(20) });
  let full = emptyFaceMap();
  for (let i = 0; i < FACE_MAX_POINTS + 5; i++) full = addFacePoint(full, 100, 60, "toxina", "2 U");
  assert.equal(full.points.length, FACE_MAX_POINTS);
  assert.ok(serializeFaceMap(full).length < 8000, "cabe en el límite del campo");
  assert.equal(serializeFaceMap(emptyFaceMap()), "");
});
