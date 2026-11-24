// Ejecutar: npm run test:gestion
import assert from "node:assert/strict";
import test from "node:test";
import { escapeCsvCell, toCsv } from "../src/server/super-admin/gestion/csv";

test("neutraliza formulas que empiezan con = + - @", () => {
  assert.equal(escapeCsvCell("=1+1"), "'=1+1");
  assert.equal(escapeCsvCell("+56 9 1234"), "'+56 9 1234");
  assert.equal(escapeCsvCell("-2"), "'-2");
  assert.equal(escapeCsvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(escapeCsvCell("\tx"), "'\tx");
});

test("comillas, punto y coma y saltos de linea van entre comillas", () => {
  assert.equal(escapeCsvCell('Clinica "Sol"'), '"Clinica ""Sol"""');
  assert.equal(escapeCsvCell("a;b"), '"a;b"');
  assert.equal(escapeCsvCell("linea1\nlinea2"), '"linea1\nlinea2"');
  assert.equal(escapeCsvCell('=HYPERLINK("x";"y")'), `"'=HYPERLINK(""x"";""y"")"`);
});

test("numeros, booleanos y vacios", () => {
  assert.equal(escapeCsvCell(-5), "-5");
  assert.equal(escapeCsvCell(1500.5), "1500.5");
  assert.equal(escapeCsvCell(true), "Si");
  assert.equal(escapeCsvCell(null), "");
  assert.equal(escapeCsvCell(undefined), "");
});

test("archivo con BOM, separador ; y CRLF", () => {
  const csv = toCsv(["Cliente", "Monto"], [["=evil", 100]]);
  assert.ok(csv.startsWith("﻿Cliente;Monto\r\n"));
  assert.ok(csv.includes("'=evil;100\r\n"));
});
