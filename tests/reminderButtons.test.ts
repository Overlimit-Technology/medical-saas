import assert from "node:assert/strict";
import test from "node:test";
import { parseReminderButton, reminderButtonPayload, reminderReplyText, samePhone } from "../src/lib/messaging/reminderButtons";

test("2.2 · payload de los botones: ida y vuelta, y rechaza lo ajeno", () => {
  assert.equal(reminderButtonPayload("confirm", "cmabc12345"), "zc:c:cmabc12345");
  assert.deepEqual(parseReminderButton("zc:x:cmabc12345"), { action: "cancel", patientId: "cmabc12345" });
  assert.equal(parseReminderButton("Confirmar"), null);
  assert.equal(parseReminderButton("zc:c:corto"), null);
  assert.equal(parseReminderButton("zc:c:cmabc12345; drop"), null);
  assert.equal(parseReminderButton(null), null);
});

test("2.2 · el teléfono que responde debe ser el del paciente", () => {
  assert.ok(samePhone("+56 9 1234 5678", "56912345678"));
  assert.ok(samePhone("912345678", "+56912345678"));
  assert.ok(!samePhone("+56 9 1234 5678", "56987654321"));
  assert.ok(!samePhone(null, "56912345678"));
  assert.ok(!samePhone("123", "123"));
});

test("2.2 · texto de respuesta al paciente", () => {
  assert.match(reminderReplyText("confirm", { done: 1, times: ["lunes 7 de diciembre, 10:30"], problem: null }), /Confirmamos tu cita \(lunes/);
  assert.match(reminderReplyText("cancel", { done: 2, times: [], problem: null }), /cancelamos tus citas|cancelamos tu citas/);
  assert.equal(reminderReplyText("cancel", { done: 0, times: [], problem: "Para cancelar con menos de 24 horas…" }), "Para cancelar con menos de 24 horas…");
  assert.match(reminderReplyText("confirm", { done: 0, times: [], problem: null }), /No encontramos una cita/);
});
