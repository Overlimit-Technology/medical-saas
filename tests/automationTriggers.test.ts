// OP01 · Disparadores de firma a distancia y tipo de tarea por defecto (sin base de datos).
import assert from "node:assert/strict";
import { test } from "node:test";
import { automationInputSchema, CONSENT_TRIGGERS, defaultTaskTitle, defaultTaskType, describeAutomation, TEMPLATES_FOR, TRIGGERS } from "../src/lib/automations/appointmentAutomations";

test("consentimiento enviado y sin firmar: horas después de enviarlo, con tarea o aviso", () => {
  const ok = automationInputSchema.parse({ name: "Firma", trigger: "consent_link_pending", offsetHours: 48, action: "task", config: { assign: "SECRETARY" } });
  assert.equal(ok.offsetHours, 48);
  assert.equal(TRIGGERS.consent_link_pending.offset, "after");
  assert.equal(describeAutomation({ trigger: "consent_link_pending", offsetHours: 48, action: "task", config: { assign: "SECRETARY" } }), "Cuando un consentimiento se envió hace 2 días y sigue sin firmar, crear una tarea para recepción.");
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

test("enviar el consentimiento: solo antes de la cita y con horas si es «faltan unas horas»", () => {
  const ok = automationInputSchema.parse({ name: "Firma 48 h antes", trigger: "before_start", offsetHours: 48, action: "consent" });
  assert.equal(ok.action, "consent");
  assert.equal(TRIGGERS.before_start.offset, "before");
  assert.deepEqual(CONSENT_TRIGGERS, ["created", "before_start", "unconfirmed_before"]);
  assert.ok(automationInputSchema.parse({ name: "Al agendar", trigger: "created", action: "consent" }));
  for (const trigger of ["cancelled", "no_show", "completed", "payment_pending", "consent_unsigned", "consent_link_pending"]) {
    assert.throws(() => automationInputSchema.parse({ name: "x", trigger, offsetHours: trigger === "completed" ? 0 : 24, action: "consent" }), /antes de la cita/, trigger);
  }
  assert.throws(() => automationInputSchema.parse({ name: "x", trigger: "before_start", offsetHours: 0, action: "consent" }), /cuántas horas antes/);
  assert.equal(
    describeAutomation({ trigger: "before_start", offsetHours: 48, action: "consent", config: {} }),
    "Cuando faltan 2 días para la cita, enviar al paciente el enlace para firmar sus consentimientos.",
  );
  assert.match(defaultTaskTitle("before_start"), /Preparar la cita/);
});
