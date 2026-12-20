// 3.4 · Cartolas de máquinas externas: lectura de cada formato (CSV y Excel), asistente de columnas y cruce.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { buildXlsx } from "../src/lib/export/xlsx";
import {
  customMapping,
  detectPreset,
  findHeaderRow,
  normalizeStatement,
  parseAmount,
  parseDateTime,
  PRESETS,
  readStatementFile,
  rowFingerprint,
} from "../src/lib/reconciliation/statement";
import { dailyReport, matchStatement, toleranceMinutes } from "../src/lib/reconciliation/match";

const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, "fixtures", "cartolas", name)));
const load = (name: string) => {
  const table = readStatementFile(fixture(name));
  const headers = table[findHeaderRow(table)];
  const preset = detectPreset(headers);
  assert.ok(preset, `formato reconocido en ${name}`);
  return { preset, ...normalizeStatement(table, PRESETS[preset!].mapping) };
};

test("3.4 · Transbank: salta el encabezado del comercio y la fila de total; montos, horas, autorización y tarjeta", () => {
  const r = load("transbank.csv");
  assert.equal(r.preset, "transbank");
  assert.equal(r.rows.length, 3);
  assert.equal(r.skipped, 1, "la fila «Total» no es una venta");
  assert.deepEqual(
    r.rows.map((x) => [x.date, x.time, x.amount, x.authCode, x.last4]),
    [
      ["2026-12-21", "10:14", 25000, "123456", "4242"],
      ["2026-12-21", "11:02", 40000, "654321", "1111"],
      ["2026-12-21", "12:30", 15000, "777888", "9999"],
    ]
  );
});

test("3.4 · Getnet, BCI y Klap", () => {
  const g = load("getnet.csv");
  assert.equal(g.preset, "getnet");
  assert.deepEqual(g.rows.map((x) => [x.date, x.time, x.amount, x.authCode]), [["2026-12-21", "09:00", 18500, "A1B2C3"], ["2026-12-21", "09:45", 7000, "Z9Y8X7"]]);
  const b = load("bci.csv");
  assert.equal(b.preset, "bci");
  assert.deepEqual(b.rows.map((x) => [x.date, x.time, x.amount, x.authCode, x.last4]), [["2026-12-21", "16:20", 32000, "000451", "3333"], ["2026-12-21", "17:05", 12000, "000452", "4444"]]);
  const k = load("klap.csv");
  assert.equal(k.preset, "klap");
  assert.deepEqual(k.rows.map((x) => [x.date, x.time, x.amount, x.authCode]), [["2026-12-21", "13:10", 50000, "K7781"]], "Klap trae fecha y hora en una celda y se usa el monto bruto");
});

test("3.4 · Excel: misma lectura que el CSV, incluidas fechas como número de serie", () => {
  // 46377 = 21-12-2026; 0.427083… = 10:15.
  const bytes = buildXlsx([
    {
      name: "Ventas",
      rows: [
        ["Fecha Venta", "Hora Venta", "Monto Venta", "Código Autorización Venta", "N° Tarjeta"],
        [46377, 0.4270833333, 25000, "123456", "4242"],
        ["21-12-2026", "11:02", "$40.000", "654321", "1111"],
      ],
    },
  ]);
  const table = readStatementFile(bytes);
  const headers = table[findHeaderRow(table)];
  assert.equal(detectPreset(headers), "transbank");
  const r = normalizeStatement(table, PRESETS.transbank.mapping);
  assert.deepEqual(r.rows.map((x) => [x.date, x.time, x.amount]), [["2026-12-21", "10:15", 25000], ["2026-12-21", "11:02", 40000]]);
});

test("3.4 · asistente: mapeo propio de un archivo desconocido", () => {
  const csv = new TextEncoder().encode("Día,Valor cobrado,Autoriz.\n12/21/2026 08:30,\"1,500\",AB12\n");
  const table = readStatementFile(csv);
  assert.equal(detectPreset(table[0]), null, "no se parece a ningún formato conocido");
  const r = normalizeStatement(table, customMapping({ date: "Día", amount: "Valor cobrado", authCode: "Autoriz.", dateOrder: "MDY" }));
  assert.deepEqual(r.missing, []);
  assert.deepEqual(r.rows.map((x) => [x.date, x.time, x.amount, x.authCode]), [["2026-12-21", "08:30", 1500, "AB12"]]);
  const bad = normalizeStatement(table, customMapping({ date: "Fecha", amount: "Valor cobrado" }));
  assert.deepEqual(bad.missing, ["fecha"]);
});

test("3.4 · montos y fechas en formatos chilenos y extranjeros", () => {
  assert.equal(parseAmount("$25.000"), 25000);
  assert.equal(parseAmount("25.000,50"), 25001);
  assert.equal(parseAmount("1,500"), 1500);
  assert.equal(parseAmount("-1.500"), -1500);
  assert.equal(parseAmount("abc"), null);
  assert.deepEqual(parseDateTime("2026-12-21T10:14:59", null, "DMY"), { date: "2026-12-21", time: "10:14" });
  assert.deepEqual(parseDateTime("21/12/26", "9:05", "DMY"), { date: "2026-12-21", time: "09:05" });
  assert.equal(parseDateTime("32/12/2026", null, "DMY"), null);
  assert.equal(rowFingerprint("BCI", { date: "2026-12-21", time: "10:14", amount: 25000, authCode: "ab1" }), rowFingerprint(" bci ", { date: "2026-12-21", time: "10:14", amount: 25000, authCode: "AB1" }));
});

test("3.4 · cruce: calza, solo en el banco y solo en Zensya", () => {
  const t = (hm: string) => new Date(`2026-12-21T${hm}:00-03:00`);
  const bank = [
    { id: "b1", machine: "BCI", at: t("10:14"), amount: 25000, authCode: "123456" },
    { id: "b2", machine: "BCI", at: t("11:02"), amount: 40000, authCode: null },
    { id: "b3", machine: "BCI", at: t("12:30"), amount: 15000, authCode: null },
    { id: "b4", machine: "BCI", at: t("15:00"), amount: 9000, authCode: null },
  ];
  const zensya = [
    { id: "z1", machine: "bci", at: t("10:40"), amount: 25000, authCode: "0123456" }, // por autorización (fuera de la tolerancia por hora)
    { id: "z2", machine: "BCI", at: t("11:10"), amount: 40000, authCode: null }, // por monto y hora (8 min)
    { id: "z3", machine: "BCI", at: t("12:50"), amount: 15000, authCode: null }, // 20 min: fuera de tolerancia
    { id: "z4", machine: "Transbank", at: t("15:00"), amount: 9000, authCode: null }, // otra máquina
  ];
  const r = matchStatement(bank, zensya, toleranceMinutes(15));
  assert.deepEqual(
    r.matches.map((m) => [m.bankId, m.zensyaId, m.by]),
    [
      ["b1", "z1", "AUTH"],
      ["b2", "z2", "AMOUNT_TIME"],
    ]
  );
  assert.deepEqual(r.bankOnly, ["b3", "b4"], "la máquina cobró y no se anotó");
  assert.deepEqual(r.zensyaOnly, ["z3", "z4"]);
  // Con más tolerancia, b3 calza.
  assert.ok(matchStatement(bank, zensya, 30).matches.some((m) => m.bankId === "b3" && m.zensyaId === "z3"));
});

test("3.4 · cruce: dos cobros iguales se reparten por cercanía y no se usan dos veces", () => {
  const t = (hm: string) => new Date(`2026-12-21T${hm}:00-03:00`);
  const bank = [
    { id: "b1", machine: "M", at: t("10:00"), amount: 10000, authCode: null },
    { id: "b2", machine: "M", at: t("10:20"), amount: 10000, authCode: null },
  ];
  const zensya = [
    { id: "z2", machine: "M", at: t("10:19"), amount: 10000, authCode: null },
    { id: "z1", machine: "M", at: t("10:02"), amount: 10000, authCode: null },
  ];
  const r = matchStatement(bank, zensya, 30);
  assert.deepEqual(r.matches.map((m) => [m.bankId, m.zensyaId]).sort(), [["b1", "z1"], ["b2", "z2"]]);
  // Autorizaciones distintas nunca calzan aunque monto y hora sí.
  const r2 = matchStatement([{ ...bank[0], authCode: "111" }], [{ ...zensya[1], authCode: "222" }], 30);
  assert.equal(r2.matches.length, 0);
});

test("3.4 · reporte por día y máquina", () => {
  const rep = dailyReport([
    { day: "2026-12-21", machine: "BCI", source: "BANK", amount: 25000, state: "MATCHED" },
    { day: "2026-12-21", machine: "BCI", source: "ZENSYA", amount: 25000, state: "MATCHED" },
    { day: "2026-12-21", machine: "BCI", source: "BANK", amount: 15000, state: "BANK_ONLY" },
    { day: "2026-12-21", machine: "Getnet", source: "ZENSYA", amount: 7000, state: "ZENSYA_ONLY" },
    { day: "2026-12-20", machine: "BCI", source: "BANK", amount: 1000, state: "REVIEWED" },
  ]);
  assert.deepEqual(
    rep.map((l) => [l.day, l.machine, l.bankTotal, l.zensyaTotal, l.matched, l.bankOnly, l.zensyaOnly, l.difference]),
    [
      ["2026-12-21", "BCI", 40000, 25000, 1, 1, 0, 15000],
      ["2026-12-21", "Getnet", 0, 7000, 0, 0, 1, -7000],
      ["2026-12-20", "BCI", 1000, 0, 0, 0, 0, 1000],
    ]
  );
  assert.equal(toleranceMinutes(null), 15);
  assert.equal(toleranceMinutes(999), 240);
});
