// Pruebas unitarias de automatizaciones (D-172, lienzo D-177) y del correo por bloques (D-178). Sin base de datos.
// Ejecutar: npm run test:crm:flows
import assert from "node:assert/strict";
import test from "node:test";
import { checkGraph, fillName, flowInputSchema, FLOW_TEMPLATES, graphFromSteps, structureProblem, type FlowGraph } from "../src/lib/crm/flows";
import { designLinks, newBlock, renderEmail, safeUrl, type EmailDesign } from "../src/lib/crm/emailDesign";

const trigger = { id: "trigger", kind: "trigger" as const, x: 0, y: 0 };

test("las plantillas son flujos válidos y listos para activar", () => {
  for (const t of FLOW_TEMPLATES) {
    assert.ok(flowInputSchema.safeParse(t.input).success, t.key);
    assert.equal(checkGraph(t.input.graph), null, t.key);
  }
});

test("un flujo lineal antiguo se arma como lienzo", () => {
  const g = graphFromSteps([{ type: "tag", tag: "a" }, { type: "wait", amount: 1, unit: "days" }]);
  assert.equal(g.nodes.length, 3);
  assert.deepEqual(g.edges.map((e) => [e.source, e.target]), [["trigger", "n1"], ["n1", "n2"]]);
  assert.equal(checkGraph(g), null);
});

test("el lienzo rechaza ciclos, conexiones al disparador y salidas repetidas", () => {
  const nodes: FlowGraph["nodes"] = [trigger, { id: "a", kind: "step", x: 0, y: 1, step: { type: "tag", tag: "x" } }, { id: "b", kind: "step", x: 0, y: 2, step: { type: "tag", tag: "y" } }];
  const cyc: FlowGraph = { nodes, edges: [{ id: "1", source: "trigger", target: "a", port: "next" }, { id: "2", source: "a", target: "b", port: "next" }, { id: "3", source: "b", target: "a", port: "next" }] };
  assert.match(structureProblem(cyc) ?? "", /vuelve a un paso anterior/);
  assert.match(structureProblem({ nodes, edges: [{ id: "1", source: "a", target: "trigger", port: "next" }] }) ?? "", /inicio/);
  assert.match(structureProblem({ nodes, edges: [{ id: "1", source: "trigger", target: "a", port: "next" }, { id: "2", source: "trigger", target: "b", port: "next" }] }) ?? "", /un solo paso/);
  assert.match(structureProblem({ nodes, edges: [{ id: "1", source: "a", target: "b", port: "yes" }] }) ?? "", /no puede usar/);
});

test("para activar: todo conectado y completo", () => {
  const g: FlowGraph = { nodes: [trigger, { id: "a", kind: "step", x: 0, y: 1, step: { type: "move", columnId: "" } }], edges: [{ id: "1", source: "trigger", target: "a", port: "next" }] };
  assert.match(checkGraph(g) ?? "", /etapa/);
  const loose: FlowGraph = { nodes: [trigger, { id: "a", kind: "step", x: 0, y: 1, step: { type: "tag", tag: "x" } }], edges: [] };
  assert.match(checkGraph(loose) ?? "", /Une el inicio/);
  const cond: FlowGraph = { nodes: [trigger, { id: "c", kind: "condition", x: 0, y: 1, cond: { field: "tag", op: "is", value: "" } }], edges: [{ id: "1", source: "trigger", target: "c", port: "next" }] };
  assert.match(checkGraph(cond) ?? "", /valor/);
});

test("{{nombre}}: primer nombre en correos, completo en tareas", () => {
  assert.equal(fillName("Hola {{nombre}}", "Ana María Soto"), "Hola Ana");
  assert.equal(fillName("Llamar a {{ Nombre }}", "Ana María Soto", true), "Llamar a Ana María Soto");
  assert.equal(fillName("Responder a {{nombre}}", "", true), "Responder a Interesado sin nombre");
});

const design = (blocks: EmailDesign["blocks"]): EmailDesign => ({ blocks, styles: { pageBg: "#eef3f6", bodyBg: "#ffffff", width: 600, font: "Arial", fontSize: 15, headingColor: "#0d1b2a", textColor: "#334155", linkColor: "#0f8f9c", buttonBg: "#50c9d5", buttonText: "#0d1b2a", buttonRadius: 999 } });

test("correo: escapa el texto y solo enlaza direcciones seguras", () => {
  const text = { ...newBlock("text"), text: '<script>alert(1)</script> [ver](javascript:alert(1)) [ok](https://zensya.cl)' } as EmailDesign["blocks"][number];
  const html = renderEmail(design([text]), { clinicName: "Sede <b>", unsubscribeUrl: "https://app.test/baja/x" });
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("javascript:"));
  assert.ok(html.includes('href="https://zensya.cl/"'));
  assert.ok(html.includes("Dejar de recibir estos correos"));
  assert.ok(html.includes("Sede &lt;b&gt;"));
  assert.equal(safeUrl("data:text/html,hola"), null);
  assert.equal(safeUrl("tel:+56 9 1234 5678"), "tel:+56 9 1234 5678");
});

test("correo: los clics solo se aceptan hacia direcciones del diseño", () => {
  const btn = { ...newBlock("button"), url: "https://reservas.test/agenda" } as EmailDesign["blocks"][number];
  const text = { ...newBlock("text"), text: "[a](https://zensya.cl/x)" } as EmailDesign["blocks"][number];
  const links = designLinks(design([btn, text]), "https://g.page/r/abc/review");
  assert.ok(links.has("https://reservas.test/agenda"));
  assert.ok(links.has("https://zensya.cl/x"));
  assert.ok(!links.has("https://otro.sitio/"));
});

import { DEFAULT_SCORE_RULES, leadScore, scoreBand } from "../src/lib/crm/leadScore";

test("puntuación de oportunidades: suma reglas, resta por inactividad y queda entre 0 y 100", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  const base = { channel: "whatsapp", priority: "urgent", tags: [], email: "a@b.test", phone: "+56911112222", estimatedBudget: 200000, lastTouch: "2026-12-01T12:00:00Z", createdAt: "2026-11-01T12:00:00Z", consent: true, aiTemperature: "HOT", converted: false };
  assert.equal(leadScore(base, DEFAULT_SCORE_RULES, now), 100);
  const cold = { ...base, channel: "email", priority: "low", email: "", estimatedBudget: null, lastTouch: null, consent: null, aiTemperature: null, createdAt: "2026-09-01T12:00:00Z" };
  assert.equal(leadScore(cold, DEFAULT_SCORE_RULES, now), 0);
  assert.equal(scoreBand(65), "alta");
  assert.equal(scoreBand(30), "media");
  assert.equal(scoreBand(10), "baja");
});
