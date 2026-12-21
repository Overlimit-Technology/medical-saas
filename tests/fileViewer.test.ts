// F-109 · Nombre con que se guarda un archivo abierto en el visor (sin base de datos).
import assert from "node:assert/strict";
import { test } from "node:test";
import { downloadNameFor, viewableInApp } from "../src/presentation/common/useFileViewer";

test("agrega la extensión según el tipo si el nombre no la trae", () => {
  assert.equal(downloadNameFor("Respaldo · Insumos", "application/pdf"), "Respaldo · Insumos.pdf");
  assert.equal(downloadNameFor("foto", "image/jpeg"), "foto.jpg");
  assert.equal(downloadNameFor("boleta.PDF", "application/pdf"), "boleta.PDF");
  assert.equal(downloadNameFor("informe", "application/vnd.ms-excel"), "informe", "tipo desconocido: sin inventar extensión");
  assert.equal(downloadNameFor("archivo", null), "archivo");
  assert.equal(downloadNameFor("  ", "application/pdf"), null);
});

test("qué se muestra dentro de la app", () => {
  assert.equal(viewableInApp("application/pdf"), true);
  assert.equal(viewableInApp("image/png"), true);
  assert.equal(viewableInApp("text/html"), true);
  assert.equal(viewableInApp("application/msword"), false);
  assert.equal(viewableInApp(null), false);
});
