// OP01 · Disparadores de firma a distancia y tipo de tarea por defecto (sin base de datos).
import assert from "node:assert/strict";
import { test } from "node:test";
import { automationInputSchema, defaultTaskTitle, defaultTaskType, describeAutomation, TEMPLATES_FOR, TRIGGERS } from "../src/lib/automations/appointmentAutomations";

test("consentimiento enviado y sin firmar: horas después de enviarlo, con tarea o aviso", () => {
  const ok = automationInputSchema.parse({ name: "Firma", trigger: "consent_link_pending", offsetHours: 48, action: "task", config: { assign: "SECRETARY" } });
  assert.equal(ok.offsetHours, 48);
  assert.equal(TRIGGERS.consent_link_pending.offset, "after");
  assert.equal(describeAutomation({ trigger: "consent_link_pending", offsetHours: 48, action: "task", config: { assign: "SECRETARY" } }), "Consentimiento enviado y sin firmar (48 horas después de enviarlo) → Crear una tarea para recepción");
  // No hay un mensaje al paciente para recordar la firma: el enlace va cifrado y no se puede reenviar el mismo.
  assert.equal(TEMPLATES_FOR.consent_link_pending, undefined);
  assert.throws(() => automationInputSchema.parse({ name: "x", trigger: "consent_link_pending", action: "message", config: { template: "recordatorio_cita" } }), /no hay un mensaje/);
  assert.match(defaultTaskTitle("consent_link_pending"), /firma/);
});

test("tipo de tarea por defecto según el disparador", () => {
  assert.equal(defaultTaskType("consent_link_pending"), "SIGNATURE");
  assert.equal(defaultTaskType("consent_unsigned"), "SIGNATURE");
  assert.equal(defaultTaskType("unconfirmed_before"), "CONFIRM");
  assert.equal(defaultTaskType("payment_pending"), "CHARGE");
  assert.equal(defaultTaskType("no_show"), "CALL");
  assert.equal(defaultTaskType("completed"), "FOLLOW_UP");
});
