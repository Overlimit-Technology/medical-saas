// Fase 3 · A quién invitar primero, audios del chat e incidentes en el menú. Reglas puras (sin base).
import assert from "node:assert/strict";
import { test } from "node:test";
import { affinity, isRelatedTreatment, isSensitiveTreatment, readInterests, topicsOf } from "../src/lib/events/audience";
import { AUDIO_MAX_BYTES, attachmentLine, audioFileName, audioSeconds, isAudioTooBig, mp3Url } from "../src/lib/chat/audio";
import { modulesFor } from "../src/lib/navigation";

test("ordena por asistencia, intereses y tratamientos, y dice el motivo", () => {
  const text = "Taller de yoga y respiración para la espalda";
  const a = affinity({ attended: 2, treatments: [], interests: [] }, text);
  const b = affinity({ attended: 0, treatments: [], interests: ["bienestar"] }, text);
  const none = affinity({ attended: 0, treatments: ["Limpieza dental"], interests: ["nutricion"] }, text);
  assert.deepEqual(a.reasons, ["Fue a 2 eventos"]);
  assert.deepEqual(b.reasons, ["Le interesa: bienestar"]);
  assert.ok(a.score > 0 && b.score > 0);
  assert.deepEqual(none, { score: 0, reasons: [] });
});

test("un tratamiento relacionado suma; las palabras de relleno no", () => {
  assert.equal(isRelatedTreatment("Kinesiología deportiva", "Charla de running para corredores"), true);
  assert.equal(isRelatedTreatment("Sesión de control", "Sesión abierta de cocina"), false);
});

test("los tratamientos de salud mental nunca cuentan ni se muestran", () => {
  for (const t of ["Psicoterapia individual", "Terapia de ansiedad", "Consulta psiquiátrica", "Taller de duelo", "Mindfulness para el estrés"]) {
    assert.equal(isSensitiveTreatment(t), true, t);
    assert.deepEqual(affinity({ attended: 0, treatments: [t], interests: [] }, `${t} charla de bienestar`), { score: 0, reasons: [] }, t);
  }
});

test("los intereses guardados se leen sin confiar en lo que venga", () => {
  assert.deepEqual(readInterests(["deporte", "otro", 3]), ["deporte"]);
  assert.deepEqual(readInterests(null), []);
  assert.deepEqual(topicsOf("Clase de cocina saludable"), ["talleres", "nutricion"]);
});

test("audio: la duración viaja en el nombre y se lee en la lista", () => {
  const name = audioFileName(102.4, "audio/webm");
  assert.equal(name, "Audio 1-42.webm");
  assert.equal(audioSeconds(name), 102);
  assert.equal(attachmentLine("audio/webm", name), "Audio de 1:42");
  assert.equal(attachmentLine("application/pdf", "receta.pdf"), "[Archivo] receta.pdf");
  assert.equal(isAudioTooBig({ fileType: "audio/webm", fileSize: AUDIO_MAX_BYTES + 1 }), true);
  assert.equal(isAudioTooBig({ fileType: "image/png", fileSize: AUDIO_MAX_BYTES + 1 }), false);
  assert.equal(mp3Url("https://res.cloudinary.com/x/video/upload/v1/a.webm"), "https://res.cloudinary.com/x/video/upload/v1/a.mp3");
  assert.equal(mp3Url("blob:http://localhost/1"), "blob:http://localhost/1");
});

test("el registro de incidentes aparece en el menú solo si la clínica lo enciende", () => {
  const ctx = { role: "SECRETARY", permissions: ["AGENDA"] };
  const has = (c: Parameters<typeof modulesFor>[0]) => modulesFor(c).some((m) => m.key === "eventosAdversos");
  assert.equal(has(ctx), false);
  assert.equal(has({ ...ctx, incidentsEnabled: true }), true);
});
