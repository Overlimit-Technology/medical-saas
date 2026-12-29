import assert from "node:assert/strict";
import { test } from "node:test";
import { networkNames, postState, postTitle, readNetworks, socialPostInput, textLimit } from "../src/lib/crm/social";

test("el texto tiene que caber en la red más corta de las elegidas", () => {
  assert.deepEqual(textLimit(["facebook", "google"]), { max: 1500, network: "google" });
  assert.equal(textLimit([]), null);
  const text = "a".repeat(1600);
  assert.ok(socialPostInput.safeParse({ text, networks: ["facebook"] }).success);
  const r = socialPostInput.safeParse({ text, networks: ["facebook", "google"] });
  assert.match(r.error?.issues[0].message ?? "", /Para Google el texto puede tener hasta/);
});

test("pide red y algo que publicar; la imagen sola sirve", () => {
  assert.equal(socialPostInput.safeParse({ text: "Hola", networks: [] }).error?.issues[0].message, "Elige en qué red va.");
  assert.equal(socialPostInput.safeParse({ text: "  ", networks: ["instagram"] }).success, false);
  assert.ok(socialPostInput.safeParse({ text: "", networks: ["instagram"], imageUrl: "https://ejemplo.cl/a.jpg" }).success);
  assert.equal(socialPostInput.safeParse({ text: "Hola", networks: ["instagram"], imageUrl: "javascript:alert(1)" }).success, false);
  assert.equal(socialPostInput.safeParse({ text: "Hola", networks: ["otra"] }).success, false);
});

test("estado: idea, programada, falta publicarla y publicada", () => {
  const now = new Date("2026-12-29T15:00:00Z");
  assert.equal(postState({ scheduledAt: null, publishedAt: null }, now), "idea");
  assert.equal(postState({ scheduledAt: "2026-12-29T16:00:00Z", publishedAt: null }, now), "planned");
  assert.equal(postState({ scheduledAt: "2026-12-29T14:00:00Z", publishedAt: null }, now), "late");
  assert.equal(postState({ scheduledAt: "2026-12-29T14:00:00Z", publishedAt: "2026-12-29T14:10:00Z" }, now), "published");
});

test("nombres de redes y título corto", () => {
  assert.equal(networkNames(["instagram", "facebook", "tiktok"]), "Instagram, Facebook y TikTok");
  assert.deepEqual(readNetworks(["tiktok", "nada", "instagram"]), ["instagram", "tiktok"]);
  assert.equal(postTitle("Tres ejercicios\npara la espalda"), "Tres ejercicios");
  assert.equal(postTitle(""), "Imagen sin texto");
  assert.ok(postTitle("palabra ".repeat(20)).length <= 49);
});
