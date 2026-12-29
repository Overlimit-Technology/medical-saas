// PA08: qué enlaces de videollamada se aceptan y hasta cuándo los ve el paciente. Sin base de datos.
import assert from "node:assert/strict";
import test from "node:test";
import { readVideoLink, videoAppName, videoLinkForPatient } from "../src/lib/agenda/videoCall";

test("acepta los enlaces de siempre, también copiados sin https", () => {
  assert.equal(readVideoLink(" https://meet.google.com/abc-defg-hij "), "https://meet.google.com/abc-defg-hij");
  assert.equal(readVideoLink("meet.google.com/abc-defg-hij"), "https://meet.google.com/abc-defg-hij");
  assert.equal(readVideoLink("https://us02web.zoom.us/j/123?pwd=aB1"), "https://us02web.zoom.us/j/123?pwd=aB1");
});

test("rechaza lo que no es una dirección segura de internet", () => {
  for (const bad of ["", "   ", null, "hola", "http://meet.google.com/abc", "javascript:alert(1)", "data:text/html,x", "https://localhost/x", "https://127.0.0.1/x", "https://[::1]/x", "https://equipo.local/x", "https://user:clave@meet.google.com/x", "https://meet.google.com:8443/x", 'https://meet.google.com/"><script>', `https://meet.google.com/${"a".repeat(700)}`])
    assert.equal(readVideoLink(bad), null, String(bad).slice(0, 60));
});

test("nombre de la aplicación, sin confundirse con sitios parecidos", () => {
  assert.equal(videoAppName("https://meet.google.com/a"), "Google Meet");
  assert.equal(videoAppName("https://us02web.zoom.us/j/1"), "Zoom");
  assert.equal(videoAppName("https://teams.live.com/meet/1"), "Teams");
  assert.equal(videoAppName("https://meet.google.com.otro.cl/a"), "meet.google.com.otro.cl");
});

test("el paciente ve el enlace mientras la cita sigue en pie, con media hora de margen", () => {
  const a = { videoLink: "https://meet.google.com/a", status: "CONFIRMED", endAt: new Date("2027-01-05T15:30:00Z") };
  assert.equal(videoLinkForPatient(a, new Date("2027-01-05T15:10:00Z")), a.videoLink);
  assert.equal(videoLinkForPatient(a, new Date("2027-01-05T15:59:00Z")), a.videoLink);
  assert.equal(videoLinkForPatient(a, new Date("2027-01-05T16:01:00Z")), null);
  assert.equal(videoLinkForPatient({ ...a, status: "CANCELLED" }, new Date("2027-01-05T15:10:00Z")), null);
  assert.equal(videoLinkForPatient({ ...a, videoLink: null }, new Date("2027-01-05T15:10:00Z")), null);
});
