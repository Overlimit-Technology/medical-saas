// F-020 · Reglas del inventario (sin base de datos).
import assert from "node:assert/strict";
import { test } from "node:test";
import { INVENTORY_LIMITS, InventoryError, allocateFefo, assertWithinLimit, cleanLot, cleanQuantity, expiryState, stockLevel } from "../src/lib/inventory/inventory";

const day = (d: string) => new Date(`${d}T12:00:00.000Z`);
const TODAY = day("2026-12-14");

test("F-020: estado del stock frente al mínimo", () => {
  assert.equal(stockLevel(0, 5), "out");
  assert.equal(stockLevel(5, 5), "low", "en el mínimo ya avisa");
  assert.equal(stockLevel(6, 5), "ok");
  assert.equal(stockLevel(1, 0), "ok", "sin mínimo nunca está bajo");
  assert.equal(stockLevel(0, 0), "out");
});

test("F-020: vencimientos por día de Chile", () => {
  assert.equal(expiryState(null, TODAY), null);
  assert.equal(expiryState(day("2026-12-13"), TODAY), "expired");
  assert.equal(expiryState(day("2026-12-14"), TODAY), "soon", "vence hoy: todavía se puede usar");
  assert.equal(expiryState(day("2027-01-13"), TODAY), "soon", "a 30 días");
  assert.equal(expiryState(day("2027-01-14"), TODAY), "ok");
});

test("F-020: las salidas usan primero lo que vence antes y nunca lo vencido", () => {
  const stocks = [
    { id: "sin", lotCode: "", expiresAt: null, quantity: 10 },
    { id: "b", lotCode: "B", expiresAt: day("2027-03-01"), quantity: 5 },
    { id: "a", lotCode: "A", expiresAt: day("2027-01-01"), quantity: 3 },
    { id: "v", lotCode: "V", expiresAt: day("2026-12-01"), quantity: 50 },
  ];
  assert.deepEqual(allocateFefo(stocks, 2, TODAY), [{ id: "a", lotCode: "A", take: 2 }]);
  assert.deepEqual(allocateFefo(stocks, 9, TODAY), [
    { id: "a", lotCode: "A", take: 3 },
    { id: "b", lotCode: "B", take: 5 },
    { id: "sin", lotCode: "", take: 1 },
  ]);
  assert.throws(() => allocateFefo(stocks, 19, TODAY), (e: unknown) => e instanceof InventoryError && e.status === 409 && /hay 18 disponibles \(y 50 vencidos/.test(e.message));
  assert.throws(() => allocateFefo(stocks, 0, TODAY), /entero mayor que 0/);
  assert.throws(() => allocateFefo(stocks, 1.5, TODAY), /entero mayor que 0/);
});

test("F-020: cantidades y lotes", () => {
  assert.equal(cleanQuantity(3), 3);
  assert.equal(cleanQuantity("4"), 4);
  for (const bad of [0, -1, 2.5, "x", null, 100_001]) assert.throws(() => cleanQuantity(bad), InventoryError, String(bad));
  assert.equal(cleanLot("  ab-12 "), "AB-12");
  assert.equal(cleanLot(undefined), "");
  assert.throws(() => cleanLot("x".repeat(41)), /40 caracteres/);
});

test("F-020: topes por plan como promete el catálogo", () => {
  assert.deepEqual(INVENTORY_LIMITS.consulta, { warehouses: 1, products: 50, lots: false });
  assert.deepEqual(INVENTORY_LIMITS.plus, { warehouses: 3, products: 500, lots: false });
  assert.deepEqual(INVENTORY_LIMITS.total, { warehouses: null, products: null, lots: true });
  assert.doesNotThrow(() => assertWithinLimit("products", "consulta", 49));
  assert.throws(() => assertWithinLimit("products", "consulta", 50), /hasta 50 productos/);
  assert.throws(() => assertWithinLimit("warehouses", "consulta", 1), /hasta 1 bodega\./);
  assert.throws(() => assertWithinLimit("warehouses", "plus", 3), /hasta 3 bodegas/);
  assert.doesNotThrow(() => assertWithinLimit("warehouses", "total", 999));
});
