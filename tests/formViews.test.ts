// 1.1 · Vistas únicas y conversión de los formularios de captación (sin base de datos).
import assert from "node:assert/strict";
import { test } from "node:test";
import { chileDay, cleanVisitorId, conversionRate, recordUniqueView, type FormViewStore } from "../src/lib/crm/formViews";

/** Imita la tabla CrmFormView (único por formulario, visitante y día) y el contador del formulario. */
function memoryStore() {
  const marks = new Set<string>();
  const views = new Map<string, number>();
  const store: FormViewStore = {
    async insertOnce(formId, visitorId, day) {
      const k = `${formId}|${visitorId}|${day}`;
      if (marks.has(k)) return false;
      marks.add(k);
      return true;
    },
    async incrementViews(formId) {
      views.set(formId, (views.get(formId) ?? 0) + 1);
    },
  };
  return { store, views: (id: string) => views.get(id) ?? 0 };
}

const at = (iso: string) => new Date(iso);

test("1.1: tres envíos embebidos dejan la conversión en 100 % o menos", async () => {
  const { store, views } = memoryStore();
  let submissions = 0;
  // Tres personas abren el formulario embebido en el sitio (?embed=1&ref=sitio) y lo envían.
  for (const visitor of ["visitante-aaa1", "visitante-bbb2", "visitante-ccc3"]) {
    await recordUniqueView(store, "form1", visitor, at("2026-12-19T15:00:00Z")); // aviso de vista del iframe
    submissions += 1;
    await recordUniqueView(store, "form1", visitor, at("2026-12-19T15:01:00Z")); // el envío también cuenta la vista
  }
  assert.equal(views("form1"), 3);
  assert.equal(conversionRate(submissions, views("form1")), 100);
});

test("1.1: si el aviso de vista no llegó, el envío la cuenta igual", async () => {
  const { store, views } = memoryStore();
  await recordUniqueView(store, "form1", "bloqueado-123", at("2026-12-19T15:00:00Z"));
  assert.equal(views("form1"), 1);
  assert.equal(conversionRate(1, views("form1")), 100);
});

test("1.1: una misma persona que recarga o envía varias veces suma una sola vista al día", async () => {
  const { store, views } = memoryStore();
  for (let i = 0; i < 5; i++) await recordUniqueView(store, "form1", "visitante-aaa1", at("2026-12-19T13:00:00Z"));
  assert.equal(views("form1"), 1);
  // Tres envíos de la misma persona: la tasa se limita a 100 %.
  assert.equal(conversionRate(3, views("form1")), 100);
  // Al día siguiente vuelve: es otra vista única.
  await recordUniqueView(store, "form1", "visitante-aaa1", at("2026-12-20T13:00:00Z"));
  assert.equal(views("form1"), 2);
  // Otro formulario se cuenta aparte.
  await recordUniqueView(store, "form2", "visitante-aaa1", at("2026-12-20T13:00:00Z"));
  assert.equal(views("form2"), 1);
});

test("1.1: el día se corta a medianoche de Chile, no de UTC", () => {
  assert.equal(chileDay(at("2026-12-20T02:30:00Z")), "2026-12-19", "23:30 del 19 en Chile (verano, UTC-3)");
  assert.equal(chileDay(at("2026-12-20T03:30:00Z")), "2026-12-20");
});

test("1.1: conversión sin vistas y redondeo", () => {
  assert.equal(conversionRate(0, 0), null);
  assert.equal(conversionRate(4, 0), null);
  assert.equal(conversionRate(1, 3), 33);
  assert.equal(conversionRate(2, 3), 67);
  assert.equal(conversionRate(-1, 3), 0);
});

test("1.1: el identificador de visitante es anónimo y acotado", () => {
  assert.equal(cleanVisitorId("3f0b2a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b"), "3f0b2a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b");
  assert.equal(cleanVisitorId("corto"), null);
  assert.equal(cleanVisitorId("tiene espacios y @"), null);
  assert.equal(cleanVisitorId(123), null);
  assert.equal(cleanVisitorId("x".repeat(65)), null);
});
