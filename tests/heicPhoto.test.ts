// PA14 · Fotos HEIC del iPhone. La muestra tiene la forma de una real: mosaico (rojo y azul), giro de 90° y fecha.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import decode from "heic-decode";
import { cameraNotes, sniffFile } from "../src/lib/imaging/picture";

const photo = new Uint8Array(readFileSync("tests/fixtures/imagenes/iphone.heic"));

test("se reconoce y se lee la fecha en que se tomó", () => {
  assert.equal(sniffFile(photo), "heic");
  assert.deepEqual(cameraNotes(photo), { orientation: 1, date: "2026-12-24" });
  assert.deepEqual(cameraNotes(photo.slice(0, 40)), { orientation: 1, date: null });
});

test("el conversor une el mosaico y la entrega derecha", async () => {
  const { width, height, data } = await decode({ buffer: photo });
  assert.deepEqual([width, height], [128, 256]);
  const at = (y: number) => Array.from(data.slice((y * width + 60) * 4, (y * width + 60) * 4 + 3));
  assert.deepEqual([at(20), at(240)], [[255, 0, 0], [0, 0, 255]]);
});

test("una foto cortada no se da por buena", async () => {
  await assert.rejects(decode({ buffer: photo.slice(0, 300) }));
});
