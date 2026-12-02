import { test } from "node:test";
import assert from "node:assert/strict";
import { isOutsideHours, pickAutoReply, type AutoReplyConfig } from "../src/lib/chat/autoReplies";

const config: AutoReplyConfig = {
  keywords: [{ keyword: "Precio", reply: "Los precios están en nuestra web." }, { keyword: "horario", reply: "Atendemos de lunes a viernes." }],
  afterHours: { enabled: true, from: "09:00", to: "19:00", reply: "Te respondemos mañana a primera hora." },
};

// 2026-12-02 15:00 Chile (UTC-3 en verano) = 18:00 UTC
const midday = new Date("2026-12-02T18:00:00Z");
// 2026-12-02 23:00 Chile = 02:00 UTC del día siguiente
const night = new Date("2026-12-03T02:00:00Z");

test("palabra clave gana, sin importar tildes ni mayúsculas", () => {
  assert.equal(pickAutoReply("¿Cuánto cuesta? ¿Cual es el PRECIO?", midday, config), "Los precios están en nuestra web.");
});

test("de día y sin palabra clave no responde", () => {
  assert.equal(pickAutoReply("hola, quiero agendar", midday, config), null);
});

test("fuera de horario responde con el mensaje de horario", () => {
  assert.equal(pickAutoReply("hola", night, config), "Te respondemos mañana a primera hora.");
});

test("la palabra clave gana al horario", () => {
  assert.equal(pickAutoReply("cual es el horario", night, config), "Atendemos de lunes a viernes.");
});

test("horario que cruza medianoche", () => {
  assert.equal(isOutsideHours(night, "22:00", "06:00"), false);
  assert.equal(isOutsideHours(midday, "22:00", "06:00"), true);
});

test("horario mal escrito no responde fuera de horario", () => {
  assert.equal(isOutsideHours(night, "9am", "19:00"), false);
});
