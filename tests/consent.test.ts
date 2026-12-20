import assert from "node:assert/strict";
import test from "node:test";
import { CONSENT_SECTION_KEYS, defaultConsentSections, hasConsent, parseNoticePreferences, validateConsentSections } from "../src/lib/consent/consent";
import { channelBlock, planChannels, type RecipientFacts } from "../src/server/messaging/policy";

const base: RecipientFacts = { email: "p@example.com", phoneE164: "+56912345678", communicationsConsent: false, channelConsent: {}, consented: true };
const wa = { connected: true, templateApproved: true };

test("2.6 · plantilla de Zensya: cinco secciones separadas y válidas", () => {
  const sections = defaultConsentSections("Clínica Centro");
  assert.deepEqual(sections.map((s) => s.key), [...CONSENT_SECTION_KEYS]);
  assert.ok(validateConsentSections(sections).ok);
  assert.match(sections[0].body, /Clínica Centro/);
});

test("2.6 · la sede no puede publicar secciones vacías o faltantes", () => {
  const sections = defaultConsentSections("X");
  assert.equal(validateConsentSections(sections.slice(0, 4)).ok, false);
  assert.equal(validateConsentSections(sections.map((s, i) => (i === 2 ? { ...s, body: "corto" } : s))).ok, false);
  assert.equal(validateConsentSections("nada").ok, false);
});

test("2.6 · hay consentimiento si lo aceptó o si antes aceptó comunicaciones", () => {
  assert.equal(hasConsent({ consentAcceptedAt: new Date() }), true);
  assert.equal(hasConsent({ consentAcceptedAt: null, communicationsConsent: true }), true);
  assert.equal(hasConsent({ consentAcceptedAt: null, communicationsConsent: false }), false);
  assert.equal(hasConsent({}), false);
});

test("2.6 · sin consentimiento: solo correo transaccional, nunca WhatsApp ni publicidad", () => {
  const no = { ...base, consented: false, communicationsConsent: true };
  assert.equal(channelBlock("email", no, true, wa), null);
  assert.equal(channelBlock("whatsapp", no, true, wa), "NO_WA_CONSENT");
  assert.equal(channelBlock("email", no, "marketing", wa), "NO_CONSENT");
  assert.equal(channelBlock("email", no, "survey", wa), "NO_CONSENT");
  assert.deepEqual(planChannels("auto", no, true, wa).usable, ["email"]);
});

test("2.6 · con consentimiento: avisos por ambos canales; publicidad solo con su casilla; encuestas salvo que las apague", () => {
  assert.deepEqual(planChannels("auto", base, true, wa).usable, ["whatsapp", "email"]);
  assert.equal(channelBlock("email", base, "marketing", wa), "NO_CONSENT");
  assert.equal(channelBlock("email", { ...base, communicationsConsent: true }, "marketing", wa), null);
  assert.equal(channelBlock("email", base, "survey", wa), null);
  assert.equal(channelBlock("email", { ...base, surveysOff: true }, "survey", wa), "NO_CONSENT");
  // Apagó WhatsApp en «Mis avisos».
  assert.equal(channelBlock("whatsapp", { ...base, channelConsent: { whatsapp: false } }, true, wa), "CHANNEL_DECLINED");
});

test("2.6 · preferencias de «Mis avisos»: solo booleanos conocidos", () => {
  assert.deepEqual(parseNoticePreferences({ whatsapp: false, marketing: true, otro: true, email: "si" }), { whatsapp: false, marketing: true });
  assert.deepEqual(parseNoticePreferences(null), {});
});
