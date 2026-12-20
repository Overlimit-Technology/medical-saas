import assert from "node:assert/strict";
import test from "node:test";
import { channelMonthlyFee, cleanNumberLabel, paidChannelsTotal, pickDefaultNumber } from "../src/lib/meta/channelNumbers";

const d = (s: string) => new Date(s);

test("2.3 · número por defecto: el marcado, o el conectado más antiguo", () => {
  const rows = [
    { id: "a", status: "CONNECTED", isDefault: false, createdAt: d("2026-01-01") },
    { id: "b", status: "CONNECTED", isDefault: true, createdAt: d("2026-02-01") },
    { id: "c", status: "DISCONNECTED", isDefault: false, createdAt: d("2025-01-01") },
  ];
  assert.equal(pickDefaultNumber(rows)?.id, "b");
  assert.equal(pickDefaultNumber(rows.map((r) => ({ ...r, isDefault: false })))?.id, "a");
  // El marcado se desconectó: sale el conectado más antiguo.
  assert.equal(pickDefaultNumber([{ ...rows[1], status: "DISCONNECTED" }, rows[0]])?.id, "a");
  assert.equal(pickDefaultNumber([rows[2]]), null);
});

test("2.3 · nombre del número", () => {
  assert.equal(cleanNumberLabel("  Recepción \n principal "), "Recepción principal");
  assert.equal(cleanNumberLabel("   "), null);
  assert.equal(cleanNumberLabel(42), null);
  assert.equal(cleanNumberLabel("x".repeat(60))?.length, 40);
});

test("2.3 · precio de canales según el plan", () => {
  for (const plan of ["esencial", "consulta", "basic"]) {
    assert.equal(channelMonthlyFee(plan, "INSTAGRAM"), 5000, plan);
    assert.equal(channelMonthlyFee(plan, "MESSENGER"), 5000, plan);
    assert.equal(channelMonthlyFee(plan, "WHATSAPP"), 0, plan);
  }
  for (const plan of ["plus", "total", "pro", "enterprise", null]) {
    assert.equal(channelMonthlyFee(plan, "INSTAGRAM"), 0, String(plan));
    assert.equal(channelMonthlyFee(plan, "MESSENGER"), 0, String(plan));
  }
});

test("2.3 · total de canales con costo: solo conectados y una vez por canal", () => {
  assert.equal(
    paidChannelsTotal([
      { channel: "INSTAGRAM", status: "CONNECTED", monthlyFeeClp: 5000 },
      { channel: "MESSENGER", status: "CONNECTED", monthlyFeeClp: 5000 },
      { channel: "MESSENGER", status: "CONNECTED", monthlyFeeClp: 5000 },
      { channel: "INSTAGRAM", status: "DISCONNECTED", monthlyFeeClp: 5000 },
      { channel: "WHATSAPP", status: "CONNECTED", monthlyFeeClp: 0 },
    ]),
    10000
  );
});
