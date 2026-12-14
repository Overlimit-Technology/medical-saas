// F-062 · Webhooks de salida (sin base).
// Ejecutar: npm run test:webhooks
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { checkWebhookUrl, isBlockedAddress, MAX_ATTEMPTS, nextRetryAt, signPayload } from "../src/lib/webhooks/webhooks";
import { isWebhookEvent } from "../src/lib/webhooks/events";
import { advanceCursor, appointmentEvent } from "../src/server/webhooks/WebhookService";
import { safePost } from "../src/server/webhooks/safePost";

test("firma: t=<unix>,v1=HMAC-SHA256 de «t.cuerpo»", () => {
  const body = '{"a":1}';
  const expected = createHmac("sha256", "whsec_x").update(`1700000000.${body}`).digest("hex");
  assert.equal(signPayload("whsec_x", body, 1700000000), `t=1700000000,v1=${expected}`);
});

test("direcciones internas bloqueadas", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "224.0.0.1", "no-es-ip"])
    assert.equal(isBlockedAddress(ip), true, ip);
  for (const ip of ["8.8.8.8", "172.32.0.1", "200.1.2.3", "2606:4700::1111"]) assert.equal(isBlockedAddress(ip), false, ip);
});

test("validación de la dirección al guardarla", () => {
  assert.equal(checkWebhookUrl("https://hooks.example.cl/zensya").ok, true);
  for (const bad of ["http://hooks.example.cl", "ftp://x.cl", "https://localhost/x", "https://10.0.0.1/x", "https://user:pw@x.cl", "https://x.cl:8443/", "https://db.internal/x", "nada"])
    assert.equal(checkWebhookUrl(bad).ok, false, bad);
  assert.equal(checkWebhookUrl("http://127.0.0.1:3199/hook", true).ok, true);
});

test("al conectar se revisa la IP real (un nombre que apunta a la máquina local se bloquea)", async () => {
  const r = await safePost("https://localhost./hook", "{}", {});
  assert.equal(r.status, null);
  assert.match(r.error ?? "", /red interna/);
});

test("reintentos: 1, 5, 30 min, 2, 6 y 12 h; luego se da por fallido", () => {
  const now = new Date("2026-12-14T12:00:00Z");
  assert.equal(nextRetryAt(1, now)?.toISOString(), "2026-12-14T12:01:00.000Z");
  assert.equal(nextRetryAt(6, now)?.toISOString(), "2026-12-15T00:00:00.000Z");
  assert.equal(nextRetryAt(MAX_ATTEMPTS, now), null);
});

test("el corte no se salta filas que comparten instante al llenar el lote", () => {
  const t = (s: number) => ({ updatedAt: new Date(s * 1000) });
  const until = new Date(99_000);
  assert.deepEqual(advanceCursor([t(1), t(2)], 3, until), { take: [t(1), t(2)], cursor: until });
  const r = advanceCursor([t(1), t(2), t(2)], 3, until);
  assert.deepEqual(r.take, [t(1)]);
  assert.equal(r.cursor.getTime(), 2000 - 1);
});

test("tipo de evento de una cita", () => {
  const cursor = new Date("2026-12-14T12:00:00Z");
  const before = new Date("2026-12-14T11:00:00Z");
  const after = new Date("2026-12-14T12:01:00Z");
  assert.equal(appointmentEvent({ createdAt: after, status: "SCHEDULED", cancelledAt: null }, cursor), "appointment.created");
  assert.equal(appointmentEvent({ createdAt: before, status: "CANCELLED", cancelledAt: after }, cursor), "appointment.cancelled");
  assert.equal(appointmentEvent({ createdAt: before, status: "CANCELLED", cancelledAt: before }, cursor), "appointment.updated");
  assert.equal(appointmentEvent({ createdAt: before, status: "CONFIRMED", cancelledAt: null }, cursor), "appointment.updated");
  assert.equal(isWebhookEvent("appointment.deleted"), false);
});
