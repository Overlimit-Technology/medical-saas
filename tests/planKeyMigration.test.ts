import assert from "node:assert/strict";
import { test } from "node:test";
import { planKeyMigrations } from "../src/lib/plans/planKeyMigration";

const rows = [
  { id: "1", clinicId: "a", planKey: "basic" },
  { id: "2", clinicId: "b", planKey: "pro" },
  { id: "3", clinicId: "c", planKey: "enterprise" },
  { id: "4", clinicId: "d", planKey: "plus" },
  { id: "5", clinicId: "e", planKey: "raro" },
];

test("migra solo las llaves antiguas", () => {
  assert.deepEqual(
    planKeyMigrations(rows).map((c) => [c.id, c.from, c.to]),
    [
      ["1", "basic", "consulta"],
      ["2", "pro", "plus"],
      ["3", "enterprise", "total"],
    ],
  );
});

test("es idempotente: aplicada una vez, la segunda pasada no cambia nada", () => {
  const changes = planKeyMigrations(rows);
  const after = rows.map((r) => ({ ...r, planKey: changes.find((c) => c.id === r.id)?.to ?? r.planKey }));
  assert.deepEqual(planKeyMigrations(after), []);
});
