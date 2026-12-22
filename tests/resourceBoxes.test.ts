// Un equipo enlazado a un box no puede botar Reportes ni Sucursales (pasó en la clínica demo). Sin base de datos.
import assert from "node:assert/strict";
import test from "node:test";
import { ResourceService } from "../src/server/resources/ResourceService";

type Row = { id: string; boxId: string | null; kind: string; name: string; isActive: boolean };

function fakeDb(boxes: Array<{ id: string; name: string; isActive: boolean }>, resources: Row[]) {
  const matches = (r: Row, w: { boxId?: { not: null }; kind?: string; name?: string; id?: { not: string } }) =>
    (w.boxId === undefined || r.boxId !== null) && (w.kind === undefined || r.kind === w.kind) && (w.name === undefined || r.name === w.name) && (w.id === undefined || r.id !== w.id.not);
  return {
    box: { findMany: async () => boxes },
    resource: {
      findMany: async ({ where }: { where: object }) => resources.filter((r) => matches(r, where)),
      findFirst: async ({ where }: { where: object }) => resources.find((r) => matches(r, where)) ?? null,
      createMany: async ({ data }: { data: Omit<Row, "id">[] }) => {
        for (const d of data) if (!resources.some((r) => r.boxId === d.boxId)) resources.push({ id: `r${resources.length + 1}`, ...d });
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => Object.assign(resources.find((r) => r.id === where.id)!, data),
    },
  } as unknown as Parameters<typeof ResourceService.syncBoxes>[1];
}

test("un equipo que ya ocupa el box se respeta y los demás boxes igual quedan sincronizados", async () => {
  const resources: Row[] = [{ id: "sillon", boxId: "dental", kind: "EQUIPMENT", name: "Sillón dental", isActive: true }];
  await ResourceService.syncBoxes("c1", fakeDb([{ id: "dental", name: "Box Dental", isActive: true }, { id: "kine", name: "Sala Kine", isActive: true }], resources));
  assert.equal(resources.filter((r) => r.boxId === "dental").length, 1, "un box, un recurso");
  assert.equal(resources[0].name, "Sillón dental", "no se renombra el equipo");
  assert.deepEqual(resources.filter((r) => r.boxId === "kine").map((r) => [r.kind, r.name]), [["BOX", "Sala Kine"]]);
});

test("el espejo de un box sigue tomando su nombre y su estado", async () => {
  const resources: Row[] = [{ id: "m", boxId: "b1", kind: "BOX", name: "Box 1", isActive: true }];
  await ResourceService.syncBoxes("c1", fakeDb([{ id: "b1", name: "Box Azul", isActive: false }], resources));
  assert.deepEqual([resources[0].name, resources[0].isActive], ["Box Azul", false]);
});
