import assert from "node:assert/strict";
import test from "node:test";
import { currentBlockers, fallbackReasonLabel, summarizeFallbacks } from "../src/lib/messaging/channelStatus";
import { SKIP_REASONS } from "../src/server/messaging/policy";

test("2.5 · cada motivo de WhatsApp tiene su explicación para «Estado del canal»", () => {
  for (const code of ["WA_NOT_CONNECTED", "WA_TEMPLATE", "WA_QUOTA", "NO_WA_CONSENT"] as const) {
    assert.ok(code in SKIP_REASONS, code);
    assert.ok(fallbackReasonLabel(code), code);
  }
  assert.equal(fallbackReasonLabel("WA_NOT_CONNECTED"), "sin WhatsApp conectado");
  assert.equal(fallbackReasonLabel("WA_TEMPLATE"), "plantilla pendiente");
  assert.equal(fallbackReasonLabel("WA_QUOTA"), "cupo agotado");
  assert.equal(fallbackReasonLabel("NO_WA_CONSENT"), "paciente sin consentimiento");
  assert.equal(fallbackReasonLabel(null), null);
});

test("2.5 · resumen de avisos por correo, del motivo más frecuente al menos", () => {
  assert.deepEqual(
    summarizeFallbacks([
      { code: "NO_WA_CONSENT", count: 2 },
      { code: "WA_TEMPLATE", count: 5 },
      { code: null, count: 9 },
      { code: "NO_WA_CONSENT", count: 1 },
    ]),
    [
      { code: "WA_TEMPLATE", label: "plantilla pendiente", count: 5 },
      { code: "NO_WA_CONSENT", label: "paciente sin consentimiento", count: 3 },
    ]
  );
});

test("2.5 · diagnóstico actual de la sede", () => {
  assert.deepEqual(currentBlockers({ connected: false, reminderTemplateStatus: null, quotaAllowed: true }), ["sin WhatsApp conectado"]);
  assert.deepEqual(currentBlockers({ connected: true, reminderTemplateStatus: "PENDING", quotaAllowed: false }), ["plantilla pendiente", "cupo agotado"]);
  assert.deepEqual(currentBlockers({ connected: true, reminderTemplateStatus: "APPROVED", quotaAllowed: true }), []);
});
