import test from "node:test";
import assert from "node:assert/strict";
import { SESSION_LIMIT_SECONDS, SESSION_TTL_SECONDS, createSessionCookieValue, renewedUntil, verifySessionCookieValue } from "@/lib/session";

const HOUR = 3600;
const LOGIN = 1_798_102_800;

test("con uso, la sesión se alarga 8 horas desde ese momento", () => {
  const session = { st: LOGIN, exp: LOGIN + SESSION_TTL_SECONDS };
  // Entró a las 8 y a las 15:30 sigue atendiendo: ya no se corta a las 16.
  assert.deepEqual(renewedUntil(LOGIN + 7.5 * HOUR, session), { exp: LOGIN + 15.5 * HOUR, startedAt: LOGIN });
});

test("a las 16 horas de haber escrito la contraseña no se alarga más", () => {
  const limit = LOGIN + SESSION_LIMIT_SECONDS;
  assert.deepEqual(renewedUntil(LOGIN + 12 * HOUR, { st: LOGIN, exp: LOGIN + 15 * HOUR }), { exp: limit, startedAt: LOGIN });
  assert.equal(renewedUntil(LOGIN + 15 * HOUR, { st: LOGIN, exp: limit }), null);
});

test("recién alargada no se vuelve a escribir", () => {
  assert.equal(renewedUntil(LOGIN + 60, { st: LOGIN, exp: LOGIN + SESSION_TTL_SECONDS }), null);
});

test("una sesión de antes de este cambio cuenta su inicio desde el vencimiento", () => {
  assert.deepEqual(renewedUntil(LOGIN + 4 * HOUR, { exp: LOGIN + SESSION_TTL_SECONDS }), { exp: LOGIN + 12 * HOUR, startedAt: LOGIN });
});

test("en un equipo compartido no pasa del plazo de la sede, y nunca se acorta", () => {
  const session = { st: LOGIN, exp: LOGIN + 6 * HOUR };
  assert.deepEqual(renewedUntil(LOGIN + 5 * HOUR, session, LOGIN + 10 * HOUR), { exp: LOGIN + 10 * HOUR, startedAt: LOGIN });
  assert.equal(renewedUntil(LOGIN + 5 * HOUR, session, LOGIN + 6 * HOUR), null);
  assert.equal(renewedUntil(LOGIN + 5 * HOUR, session, LOGIN + 2 * HOUR), null);
});

test("el inicio viaja firmado: cambiarlo a mano invalida la sesión", () => {
  const exp = Math.floor(Date.now() / 1000) + HOUR;
  const value = createSessionCookieValue({ userId: "u", role: "DOCTOR", exp, st: LOGIN }, "clave-de-prueba");
  assert.equal(verifySessionCookieValue(value, "clave-de-prueba")?.st, LOGIN);
  const forged = `${Buffer.from(JSON.stringify({ userId: "u", role: "DOCTOR", exp, st: exp })).toString("base64url")}.${value.split(".")[1]}`;
  assert.equal(verifySessionCookieValue(forged, "clave-de-prueba"), null);
});
