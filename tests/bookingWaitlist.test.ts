// F-016 · «Avísame si se libera» desde la reserva online: validación del rango (sin base).
// Ejecutar: npm run test:reserva-lista-espera
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkWaitlistRange, PUBLIC_WAITLIST_MAX_SPAN_DAYS, PUBLIC_WAITLIST_MAX_START_DAYS } from "../src/server/booking/bookingWaitlist";

const today = "2026-12-14";

test("acepta un rango válido desde hoy", () => {
  assert.equal(checkWaitlistRange(today, "2026-12-28", today), null);
  assert.equal(checkWaitlistRange(today, today, today), null, "un solo día sirve");
  assert.equal(checkWaitlistRange("2027-02-12", "2027-03-14", today), null, `empieza en ${PUBLIC_WAITLIST_MAX_START_DAYS} días y dura ${PUBLIC_WAITLIST_MAX_SPAN_DAYS}`);
});

test("rechaza fechas mal escritas, pasadas, lejanas, al revés o demasiado largas", () => {
  assert.match(checkWaitlistRange("14-12-2026", "2026-12-20", today)!, /Elige las fechas/);
  assert.match(checkWaitlistRange("2026-12-13", "2026-12-20", today)!, /anterior a hoy/);
  assert.match(checkWaitlistRange("2027-02-13", "2027-02-20", today)!, /próximos 60 días/);
  assert.match(checkWaitlistRange("2026-12-20", "2026-12-19", today)!, /final no puede ser anterior/);
  assert.match(checkWaitlistRange(today, "2027-01-14", today)!, /hasta 30 días/);
});
