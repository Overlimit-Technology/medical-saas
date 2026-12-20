// 2.1 (b): «Guardar en ficha» desde la bandeja.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { attachmentTitle, NOT_LINKED_MESSAGE, recordFileType } from "../src/lib/messaging/attachmentToRecord";
import { privateResourceType } from "../src/lib/cloudinary";

test("se aceptan PDF, fotos, audios y documentos de oficina; no ejecutables ni tipos raros", () => {
  assert.deepEqual(recordFileType("application/pdf"), { mime: "application/pdf", ext: "pdf" });
  assert.deepEqual(recordFileType("image/jpeg"), { mime: "image/jpeg", ext: "jpg" });
  assert.deepEqual(recordFileType("audio/ogg; codecs=opus"), { mime: "audio/ogg", ext: "ogg" });
  assert.equal(recordFileType("application/x-msdownload"), null);
  assert.equal(recordFileType("text/html"), null);
  assert.equal(recordFileType(null), null);
});

test("el título dice qué es, por dónde llegó y cuándo", () => {
  const at = new Date("2026-12-20T15:00:00Z");
  assert.equal(attachmentTitle({ channel: "WHATSAPP", name: null, type: "image", receivedAt: at }), "Foto recibido por WhatsApp · 20-12-2026");
  assert.equal(attachmentTitle({ channel: "INSTAGRAM", name: "examen.pdf", type: "document", receivedAt: at }), "examen.pdf · recibido por Instagram · 20-12-2026");
});

test("en Cloudinary, imágenes y PDF siguen como imagen; audio como video; Word como archivo", () => {
  assert.equal(privateResourceType("image/png"), "image");
  assert.equal(privateResourceType("application/pdf"), "image");
  assert.equal(privateResourceType("audio/ogg"), "video");
  assert.equal(privateResourceType("application/vnd.openxmlformats-officedocument.wordprocessingml.document"), "raw");
});

test("sin paciente vinculado se pide vincularlo primero, y el endpoint exige permiso de pacientes", () => {
  assert.match(NOT_LINKED_MESSAGE, /Vincula la conversación a un paciente/);
  const route = readFileSync("src/app/api/chat-meta/media/save/route.ts", "utf8");
  assert.match(route, /requireMetaChat\(req, \{ mutating: true \}\)/);
  assert.match(route, /canPerform\(session, "PATIENTS", "edit"\)/);
  const service = readFileSync("src/server/chat-meta/saveAttachmentToRecord.ts", "utf8");
  assert.match(service, /NOT_LINKED/);
  assert.match(service, /savePatientDocument/, "usa el mismo almacenamiento y la cuota de PatientDocument");
  assert.match(service, /direction !== "INBOUND"/);
});
