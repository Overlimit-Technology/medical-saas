// Ejecutar: npm run test:dashboard:period
// Periodos y catalogo del panel personalizable del admin. Fecha fija: lunes 2-nov-2026.
import assert from "node:assert/strict";
import test from "node:test";
import { bucketIndex, resolvePeriod } from "../src/lib/dashboard/period";
import { DEFAULT_LAYOUT, METRICS, chartsFor, clampSpan, layoutSchema, newWidget, normalizeWidget, readLayout, spanFits } from "../src/lib/dashboard/catalog";

const today = "2026-11-02";

test("semana: de lunes a domingo, con 7 tramos y la semana anterior", () => {
  const r = resolvePeriod("week", 0, today);
  assert.equal(r.start, "2026-11-02");
  assert.equal(r.end, "2026-11-09");
  assert.equal(r.prevStart, "2026-10-26");
  assert.equal(r.prevEnd, "2026-11-02");
  assert.equal(r.buckets.length, 7);
  assert.equal(r.buckets[0].label, "Lun 2");
  assert.equal(r.label, "Semana del 2 nov al 8 nov 2026");
});

test("semana que cruza el año", () => {
  const r = resolvePeriod("week", 0, "2027-01-01");
  assert.equal(r.start, "2026-12-28");
  assert.equal(r.end, "2027-01-04");
});

test("mes: tramos diarios y mes anterior completo", () => {
  const r = resolvePeriod("month", 0, today);
  assert.equal(r.start, "2026-11-01");
  assert.equal(r.end, "2026-12-01");
  assert.equal(r.prevStart, "2026-10-01");
  assert.equal(r.buckets.length, 30);
  assert.equal(r.label, "Noviembre 2026");
});

test("mes movido hacia atras cruza de año", () => {
  const r = resolvePeriod("month", -11, today);
  assert.equal(r.start, "2025-12-01");
  assert.equal(r.end, "2026-01-01");
  assert.equal(r.label, "Diciembre 2025");
});

test("trimestre: tramos semanales sin pasarse del fin", () => {
  const r = resolvePeriod("quarter", 0, today);
  assert.equal(r.start, "2026-10-01");
  assert.equal(r.end, "2027-01-01");
  assert.equal(r.prevStart, "2026-07-01");
  assert.equal(r.label, "4.º trimestre 2026");
  assert.equal(r.buckets.length, 14);
  assert.equal(r.buckets[r.buckets.length - 1].end, "2027-01-01");
  // Los tramos se tocan sin huecos.
  r.buckets.slice(1).forEach((b, i) => assert.equal(b.start, r.buckets[i].end));
});

test("semestre y año: tramos mensuales", () => {
  const s = resolvePeriod("semester", 0, today);
  assert.equal(s.start, "2026-07-01");
  assert.equal(s.end, "2027-01-01");
  assert.equal(s.prevStart, "2026-01-01");
  assert.equal(s.buckets.map((b) => b.label).join(","), "Jul,Ago,Sep,Oct,Nov,Dic");
  assert.equal(s.label, "2.º semestre 2026");

  const y = resolvePeriod("year", -1, today);
  assert.equal(y.start, "2025-01-01");
  assert.equal(y.end, "2026-01-01");
  assert.equal(y.buckets.length, 12);
  assert.equal(y.label, "2025");
});

test("el desplazamiento se limita", () => {
  assert.equal(resolvePeriod("month", -999, today).offset, -36);
  assert.equal(resolvePeriod("month", Number.NaN, today).offset, 0);
});

test("bucketIndex ubica la fecha en su tramo", () => {
  const r = resolvePeriod("year", 0, today);
  assert.equal(bucketIndex(r.buckets, "2026-01-01"), 0);
  assert.equal(bucketIndex(r.buckets, "2026-11-30"), 10);
  assert.equal(bucketIndex(r.buckets, "2027-01-01"), -1);
});

test("catalogo: cada metrica tiene un grafico por defecto valido y ids unicos", () => {
  const ids = new Set<string>();
  for (const def of METRICS) {
    assert.ok(!ids.has(def.id), `id repetido: ${def.id}`);
    ids.add(def.id);
    assert.ok(chartsFor(def).includes(def.defaultChart), `${def.id} no admite ${def.defaultChart}`);
  }
});

test("el diseño por defecto es valido, respeta los minimos y nada se pisa", async () => {
  const { choca } = await import("../src/lib/dashboard/pack");
  assert.ok(layoutSchema.safeParse(DEFAULT_LAYOUT).success);
  for (const w of DEFAULT_LAYOUT.widgets) {
    assert.deepEqual(normalizeWidget(w), { ...w, filters: w.filters ?? null }, `${w.id} no cumple los minimos`);
    assert.ok(w.x != null && w.y != null, `${w.id} no tiene casilla`);
  }
  const items = DEFAULT_LAYOUT.widgets.map((w) => ({ id: w.id, x: w.x!, y: w.y!, w: w.w, h: w.h }));
  for (const a of items) for (const b of items) assert.ok(!choca(a, b), `${a.id} pisa a ${b.id}`);
});

test("normalizeWidget corrige grafico no admitido, un tamaño fuera de la rejilla y una casilla que se sale", () => {
  const w = normalizeWidget({ ...newWidget("agenda_today"), chart: "donut", w: 15, h: 0, goal: 5 });
  assert.equal(w.chart, "list");
  assert.equal(w.w, 12);
  assert.equal(w.h, 3);
  assert.ok(spanFits(w.chart, w));
  assert.equal(w.goal, null);
  const corrido = normalizeWidget({ ...newWidget("revenue", "spark"), w: 6, h: 3, x: 9, y: 2 });
  assert.deepEqual([corrido.x, corrido.y], [6, 2], "si no cabe a la derecha, se corre a la izquierda");
});

test("el tamaño es libre en casillas enteras, con un minimo por grafico", () => {
  assert.deepEqual(clampSpan("area", { w: 9, h: 6 }), { w: 9, h: 6 });
  assert.deepEqual(clampSpan("kpi", { w: 3, h: 9 }), { w: 3, h: 9 });
  assert.deepEqual(clampSpan("list", { w: 1, h: 1 }), { w: 4, h: 3 }, "un grafico no baja de 4x3");
  assert.deepEqual(clampSpan("kpi", { w: 1, h: 1 }), { w: 3, h: 3 }, "una cifra no baja de 3x3");
  assert.deepEqual(clampSpan("kpi", { w: 7.6, h: 3.2 }), { w: 8, h: 3 }, "se engancha a la casilla mas cercana");
  assert.deepEqual(clampSpan("bar", { w: 20, h: 40 }), { w: 12, h: 24 }, "no se sale de la rejilla");
});

test("cada widget nuevo entra con un tamaño que su grafico admite", () => {
  for (const def of METRICS) {
    const w = newWidget(def.id);
    assert.ok(spanFits(w.chart, w), `${def.id}: ${w.chart} no cabe en ${w.w}x${w.h}`);
  }
});

test("readLayout pasa los diseños viejos (v1, v2) a la rejilla de 12 columnas", () => {
  const v1 = readLayout({
    version: 1,
    period: "week",
    widgets: [
      { id: "a", metric: "appointments", chart: "spark", w: 3, h: 2, period: null, title: null, goal: null },
      { id: "b", metric: "appointments", chart: "area", w: 12, h: 4, period: null, title: null, goal: null },
      { id: "c", metric: "appointments_by_status", chart: "donut", w: 9, h: 4, period: null, title: null, goal: null },
      { id: "d", metric: "no_existe", chart: "kpi", w: 3, h: 2, period: null, title: null, goal: null },
    ],
  })!;
  assert.equal(v1.version, 4);
  assert.equal(v1.period, "week");
  const v1Size = Object.fromEntries(v1.widgets.map((w) => [w.id, [w.w, w.h]]));
  assert.deepEqual(v1Size, { a: [3, 3], b: [12, 6], c: [9, 6] });
  assert.ok(v1.widgets.every((w) => w.x != null && w.y != null), "todos quedan con casilla");

  const v2 = readLayout({
    version: 2,
    period: "month",
    widgets: [{ id: "e", metric: "revenue", chart: "spark", size: "full", period: null, title: null, goal: null }],
  })!;
  assert.deepEqual(v2.widgets.map((w) => [w.id, w.w, w.h, w.x, w.y]), [["e", 12, 3, 0, 0]]);
});

test("readLayout pasa la grilla de 4 columnas (v3) a 12: cada celda son 3x3 casillas y todo sube", () => {
  const v3 = readLayout({
    version: 3,
    period: "month",
    widgets: [
      { id: "f", metric: "revenue", chart: "spark", w: 2, h: 1, x: 2, y: 1, period: null, title: null, goal: null },
      { id: "g", metric: "new_patients", chart: "kpi", w: 1, h: 1, x: null, y: null, period: null, title: null, goal: null },
      { id: "h", metric: "appointments", chart: "area", w: 4, h: 2, period: null, title: null, goal: null },
    ],
  })!;
  assert.equal(v3.version, 4);
  const at = Object.fromEntries(v3.widgets.map((w) => [w.id, [w.x, w.y, w.w, w.h]]));
  assert.deepEqual(at, { f: [6, 0, 6, 3], g: [0, 0, 3, 3], h: [0, 3, 12, 6] });
  assert.ok(layoutSchema.safeParse(v3).success);
});

test("layoutSchema rechaza metricas desconocidas", () => {
  const bad = { ...DEFAULT_LAYOUT, widgets: [{ ...DEFAULT_LAYOUT.widgets[0], metric: "no_existe" }] };
  assert.equal(layoutSchema.safeParse(bad).success, false);
});

test("compacta: todo sube hasta donde puede y nada se pisa", async () => {
  const { compacta } = await import("../src/lib/dashboard/pack");
  const out = compacta(
    [
      { id: "a", x: 0, y: 4, w: 6, h: 3 },
      { id: "b", x: 6, y: 9, w: 6, h: 3 },
      { id: "c", x: 0, y: 10, w: 12, h: 2 },
    ],
    null
  );
  assert.deepEqual(out.map((i) => [i.id, i.x, i.y]), [["a", 0, 0], ["b", 6, 0], ["c", 0, 3]]);
});

test("previa: el que se mueve queda fijo, los vecinos se apartan y desde la base es reversible", async () => {
  const { previa } = await import("../src/lib/dashboard/pack");
  const base = [
    { id: "a", x: 0, y: 0, w: 6, h: 3 },
    { id: "b", x: 6, y: 0, w: 6, h: 3 },
    { id: "c", x: 0, y: 3, w: 12, h: 3 },
  ];
  // "c" sube a la primera fila: "a" y "b" bajan por debajo.
  const lay = previa(base, { ...base[2], y: 0 });
  assert.deepEqual(lay.find((i) => i.id === "c"), { id: "c", x: 0, y: 0, w: 12, h: 3 });
  assert.equal(lay.find((i) => i.id === "a")!.y, 3);
  assert.equal(lay.find((i) => i.id === "b")!.y, 3);
  // Volver a su sitio desde la base deja todo como estaba.
  assert.deepEqual(previa(base, base[2]), base);
});

test("placeAll: los que tienen casilla se quedan y los demas van al primer lugar libre", async () => {
  const { placeAll } = await import("../src/lib/dashboard/pack");
  const out = placeAll(
    [
      { id: "a", w: 6, h: 3, x: 6, y: 0 },
      { id: "b", w: 3, h: 3 },
      { id: "c", w: 6, h: 3 },
      { id: "d", w: 12, h: 3, x: 0, y: 1 }, // choca con "a" y "b": se ubica de nuevo
    ],
    12
  );
  assert.deepEqual(out.map((i) => [i.id, i.x, i.y]), [["a", 6, 0], ["b", 0, 0], ["c", 0, 3], ["d", 0, 6]]);
});

test("narrowLayout: los chicos van a media fila y el resto a fila completa, en orden de lectura", async () => {
  const { narrowLayout } = await import("../src/lib/dashboard/pack");
  const out = narrowLayout(
    [
      { id: "a", x: 0, y: 0, w: 3, h: 3 },
      { id: "b", x: 3, y: 0, w: 3, h: 3 },
      { id: "c", x: 6, y: 0, w: 6, h: 3 },
      { id: "d", x: 0, y: 3, w: 12, h: 6 },
    ],
    12,
    true
  );
  assert.deepEqual(out.map((i) => [i.id, i.x, i.y, i.w]), [["a", 0, 0, 6], ["b", 6, 0, 6], ["c", 0, 3, 12], ["d", 0, 6, 12]]);
  assert.ok(narrowLayout(out, 12, false).every((i) => i.w === 12 && i.x === 0), "sin mitades, todos a fila completa");
});

test("herramientas: archivos y acceso directo, con su grafico y tamaño", () => {
  const files = newWidget("files");
  assert.equal(files.chart, "files");
  assert.deepEqual({ w: files.w, h: files.h }, { w: 6, h: 6 });
  const shortcut = newWidget("shortcut");
  assert.equal(shortcut.chart, "shortcut");
  assert.ok(spanFits("shortcut", { w: 3, h: 3 }), "el acceso directo cabe en 3x3");
  assert.deepEqual(clampSpan("files", { w: 1, h: 1 }), { w: 4, h: 3 }, "archivos necesita mas espacio");
});

test("icono, archivos y enlace se guardan y se leen; lo invalido se descarta", () => {
  const base = { ...newWidget("shortcut"), id: "s1", icon: { name: "calendar-check", color: "ambar", size: "lg" }, link: { href: "/agenda", label: "Agenda" } };
  const stored = {
    id: "f1",
    name: "informe.pdf",
    mime: "application/pdf",
    size: 2048,
    url: "/api/dashboard/files/abc.pdf",
    storage: "local",
    key: "abc.pdf",
    uploadedAt: "2026-11-03T10:00:00.000Z",
  };
  const files = { ...newWidget("files"), id: "f", files: [stored] };
  const layout = readLayout({ version: 4, period: "month", widgets: [base, files] });
  assert.equal(layout?.widgets[0].icon?.name, "calendar-check");
  assert.equal(layout?.widgets[0].link?.href, "/agenda");
  assert.equal(layout?.widgets[1].files?.[0].name, "informe.pdf");
  assert.ok(layoutSchema.safeParse(layout).success);

  assert.equal(layoutSchema.safeParse({ ...layout, widgets: [{ ...base, icon: { name: "<script>", color: "ambar", size: "lg" } }] }).success, false, "nombre de icono raro");
  assert.equal(layoutSchema.safeParse({ ...layout, widgets: [{ ...base, icon: { name: "star", color: "violeta", size: "lg" } }] }).success, false, "solo colores de Zensya");
  assert.equal(layoutSchema.safeParse({ ...layout, widgets: [{ ...base, link: { href: "https://otro.sitio", label: "x" } }] }).success, false, "solo rutas de la app");
  assert.equal(layoutSchema.safeParse({ ...layout, widgets: [{ ...files, files: [{ ...stored, size: 50 * 1024 * 1024 }] }] }).success, false, "archivo sobre el limite");
});

test("subida: tipos permitidos, tamaño maximo y mensajes claros", async () => {
  const { validateUpload } = await import("../src/server/dashboard/dashboardFiles");
  assert.equal(validateUpload("foto.JPG", "image/jpeg", 1000), null);
  assert.equal(validateUpload("planilla.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", 1000), null);
  assert.equal(validateUpload("datos.csv", "", 1000), null, "sin tipo informado se confia en la extension");
  assert.match(validateUpload("virus.exe", "application/x-msdownload", 1000) ?? "", /No se pueden subir archivos \.exe/);
  assert.match(validateUpload("grande.pdf", "application/pdf", 11 * 1024 * 1024) ?? "", /El máximo es 10 MB/);
  assert.match(validateUpload("falso.png", "application/pdf", 1000) ?? "", /no coincide/);
  assert.match(validateUpload("vacio.pdf", "application/pdf", 0) ?? "", /vacío/);
});
