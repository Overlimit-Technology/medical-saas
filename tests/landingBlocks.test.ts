// F-048 · Reglas de los bloques del editor de landings (sin base de datos).
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanBlocks, ctaHref, emptyBlock, LANDING_MAX_BLOCKS, LandingError, parseBlocks, starterBlocks, type LandingBlock } from "../src/lib/landing/landingBlocks";

const IMG = "https://res.cloudinary.com/demo/image/upload/v1/clinica/portada.jpg";

test("F-048: la plantilla inicial y los bloques vacíos pasan la validación (salvo la imagen sin subir)", () => {
  assert.equal(cleanBlocks(starterBlocks("Limpieza facial")).length, 3);
  for (const k of ["hero", "text", "benefits", "faq", "testimonial", "cta"] as const) assert.doesNotThrow(() => cleanBlocks([emptyBlock(k)]), k);
  assert.throws(() => cleanBlocks([emptyBlock("image")]), LandingError);
});

test("F-048: el texto se guarda tal cual (se dibuja como texto) y se recorta", () => {
  const [b] = cleanBlocks([{ kind: "text", title: "  Hola  ", body: "<script>alert(1)</script>\r\nlínea 2" }]);
  assert.deepEqual(b, { kind: "text", title: "Hola", body: "<script>alert(1)</script>\nlínea 2" });
});

test("F-048: imágenes solo subidas por la clínica y botones solo a destinos conocidos", () => {
  assert.throws(() => cleanBlocks([{ kind: "image", url: "https://otro-sitio.com/x.jpg", caption: "" }]), /no es válida/);
  assert.throws(() => cleanBlocks([{ kind: "hero", title: "T", subtitle: "", imageUrl: "javascript:alert(1)" }]), /no es válida/);
  assert.equal(cleanBlocks([{ kind: "image", url: IMG, caption: "Sala" }]).length, 1);
  assert.throws(() => cleanBlocks([{ kind: "cta", label: "Ir", target: "url", url: "javascript:alert(1)", note: "" }]), /https:\/\//);
  assert.throws(() => cleanBlocks([{ kind: "cta", label: "Ir", target: "ftp", url: null, note: "" }]), /a dónde lleva/);
  assert.throws(() => cleanBlocks([{ kind: "script", body: "x" }]), /No reconocemos/);
  // Un botón a la reserva no guarda ningún enlace propio.
  const [cta] = cleanBlocks([{ kind: "cta", label: "Reservar", target: "booking", url: "https://malo.com", note: "" }]);
  assert.equal((cta as Extract<LandingBlock, { kind: "cta" }>).url, null);
});

test("F-048: límites y campos obligatorios con mensajes claros", () => {
  assert.throws(() => cleanBlocks([]), /al menos un bloque/);
  assert.throws(() => cleanBlocks(Array.from({ length: LANDING_MAX_BLOCKS + 1 }, () => emptyBlock("text"))), /hasta 25 bloques/);
  assert.throws(() => cleanBlocks([{ kind: "hero", title: "", subtitle: "", imageUrl: null }]), /Completa el título del bloque 1/);
  assert.throws(() => cleanBlocks([{ kind: "benefits", title: "", items: ["", " "] }]), /al menos un beneficio/);
  assert.throws(() => cleanBlocks([{ kind: "faq", title: "", items: [{ q: "¿Duele?", a: "" }] }]), /necesita su respuesta/);
  assert.throws(() => cleanBlocks([{ kind: "text", title: "", body: "x".repeat(2001) }]), /hasta 2000/);
  assert.throws(() => cleanBlocks([{ kind: "benefits", title: "", items: Array.from({ length: 13 }, (_, i) => `b${i}`) }]), /hasta 12/);
});

test("F-048: lo guardado se lee sin confiar: un bloque dañado se omite y no rompe la página", () => {
  const stored = [emptyBlock("hero"), { kind: "image", url: "https://evil.example/x.png" }, null, emptyBlock("cta")];
  assert.deepEqual(parseBlocks(stored).map((b) => b.kind), ["hero", "cta"]);
  assert.deepEqual(parseBlocks("no es una lista"), []);
});

test("F-048: destino de cada botón según los datos de la clínica", () => {
  const clinic = { bookingUrl: "/reservar/abc", phone: "+56 9 1234 5678", whatsapp: null };
  const cta = (target: "booking" | "whatsapp" | "phone" | "url", url: string | null = null) => ({ kind: "cta" as const, label: "x", target, url, note: "" });
  assert.equal(ctaHref(cta("booking"), clinic), "/reservar/abc");
  assert.equal(ctaHref(cta("whatsapp"), clinic), "https://wa.me/56912345678");
  assert.equal(ctaHref(cta("phone"), clinic), "tel:+56912345678");
  assert.equal(ctaHref(cta("url", "https://clinica.cl/promo"), clinic), "https://clinica.cl/promo");
  assert.equal(ctaHref(cta("booking"), { bookingUrl: null, phone: null, whatsapp: null }), null, "sin reserva online no hay botón");
  assert.equal(ctaHref(cta("phone"), { bookingUrl: null, phone: "123", whatsapp: null }), null, "teléfono incompleto");
});
