// F-032 · Reglas de los grupos del chat del equipo (sin base).
// Ejecutar: npm run test:chat-grupos
import assert from "node:assert/strict";
import { test } from "node:test";
import { canManageGroup, cleanGroupName, isAllowedAttachmentUrl, memberDiff, systemLine, mentionedIds } from "../src/lib/chat/groups";

test("nombre: espacios normalizados y máximo 60", () => {
  assert.equal(cleanGroupName("  Turno   tarde "), "Turno tarde");
  assert.equal(cleanGroupName("   "), null);
  assert.equal(cleanGroupName("x".repeat(61)), null);
});

test("administra quien lo creó o un administrador, siempre que esté dentro", () => {
  assert.equal(canManageGroup({ isMember: true, isCreator: true, role: "SECRETARY" }), true);
  assert.equal(canManageGroup({ isMember: true, isCreator: false, role: "ADMIN" }), true);
  assert.equal(canManageGroup({ isMember: true, isCreator: false, role: "DOCTOR" }), false);
  assert.equal(canManageGroup({ isMember: false, isCreator: true, role: "ADMIN" }), false);
});

test("cambios de integrantes: quien edita nunca se quita a sí mismo", () => {
  assert.deepEqual(memberDiff(["a", "b", "c"], ["b", "d"], "a"), { add: ["d"], remove: ["c"], total: 3 });
  assert.deepEqual(memberDiff(["a", "b"], [], "a"), { add: [], remove: ["b"], total: 1 });
  assert.deepEqual(memberDiff(["a"], ["b", "b", ""], "a"), { add: ["b"], remove: [], total: 2 });
});

test("adjuntos solo desde el Cloudinary de la app", () => {
  assert.equal(isAllowedAttachmentUrl("https://res.cloudinary.com/zensya/image/upload/v1/a.png", "zensya"), true);
  assert.equal(isAllowedAttachmentUrl("https://res.cloudinary.com/otro/image/upload/a.png", "zensya"), false);
  assert.equal(isAllowedAttachmentUrl("http://res.cloudinary.com/zensya/a.png", "zensya"), false);
  assert.equal(isAllowedAttachmentUrl("https://evil.example/a.pdf", undefined), false);
  assert.equal(isAllowedAttachmentUrl("no es url", "zensya"), false);
});

test("avisos de sistema", () => {
  assert.equal(systemLine("renamed", "Ana", "Recepción"), "Ana cambió el nombre a «Recepción»");
  assert.equal(systemLine("left", "Ana"), "Ana salió del grupo");
});

test("menciones: @Nombre con borde de palabra, nombres largos primero y @todos", () => {
  const members = [
    { id: "yo", name: "Paz Soto" },
    { id: "ana", name: "Ana" },
    { id: "anam", name: "Ana María" },
    { id: "luis", name: "Luis Rojas" },
  ];
  assert.deepEqual(mentionedIds("Hola @Ana María, ¿viste?", members, "yo"), ["anam"]);
  assert.deepEqual(mentionedIds("@Ana María y @ana revisen", members, "yo").sort(), ["ana", "anam"]);
  assert.deepEqual(mentionedIds("@Anabel no es del grupo", members, "yo"), []);
  assert.deepEqual(mentionedIds("correo@ana.cl no es mención", members, "yo"), []);
  assert.deepEqual(mentionedIds("me escribo a mí @Paz Soto", members, "yo"), []);
  assert.deepEqual(mentionedIds("@todos reunión a las 9", members, "yo").sort(), ["ana", "anam", "luis"]);
  assert.deepEqual(mentionedIds("sin menciones", members, "yo"), []);
});
