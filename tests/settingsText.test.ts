// Configuración: textos que la gente escribe o lee (no necesita base).
import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_TEMPLATES, isOwnText } from "../src/domain/clinic-settings/entities/EmailTemplate";
import { groupRepeated, readableSummary } from "../src/lib/audit/catalog";
import { FIRST_MESSAGE_MAX, buildFirstMessage, firstMessageData, firstMessageExample, firstMessageTitle, isZensyaText } from "../src/lib/chat/firstMessages";
import { runProblem } from "../src/lib/run";
import { NOTICES, subjectToRead, subjectToSave, withExamples } from "../src/presentation/settings/notices/notices";

test("primer mensaje: se escribe con palabras y WhatsApp lo recibe con números", () => {
  const made = buildFirstMessage("Control anual", "Hola {nombre}, tu control es el {fecha}");
  assert.ok(made.ok);
  assert.equal(made.name, "control_anual__nombre_fecha");
  assert.equal(made.body, "Hola {{1}}, tu control es el {{2}}.", "no puede terminar en un dato: se cierra con un punto");
  assert.equal(made.examples.length, 2);
  assert.equal(firstMessageTitle(made.name), "Control anual");
  assert.equal(firstMessageData(made.name, made.body, 2).some((d) => d.startsWith("Dato ")), false, "sabe qué es cada dato");
  assert.doesNotMatch(firstMessageExample(made.name, made.body), /\{\{/);
});

test("primer mensaje: dice qué corregir antes de mandarlo", () => {
  const problem = (title: string, text: string, taken?: string[]) => {
    const r = buildFirstMessage(title, text, taken);
    return r.ok ? null : r.problem;
  };
  assert.match(problem("", "Hola")!, /nombre corto/);
  assert.match(problem("Control anual", "")!, /Escribe el mensaje/);
  assert.match(problem("Control anual", "Hola", ["control_anual__nombre"])!, /Ya tienes un texto/);
  assert.match(problem("Control", "Hola {rut}")!, /No conocemos el dato/);
  assert.match(problem("Control", "Hola {nombre}, sí {nombre}")!, /una sola vez/);
  assert.match(problem("Control", "{nombre}, hola")!, /partir con una palabra/);
  assert.match(problem("Control", `Hola ${"a".repeat(FIRST_MESSAGE_MAX)}`)!, /muy largo/);
  assert.equal(problem("Control", "Hola, te esperamos."), null);
});

test("primer mensaje creado fuera de Zensya: solo se deduce lo evidente", () => {
  assert.deepEqual(firstMessageData("aviso_viejo", "Hola {{1}}, código {{2}}", 2).slice(1), ["Dato 2"]);
  assert.equal(isZensyaText("zensya_recordatorio"), true);
  assert.equal(isZensyaText("control_anual"), false);
});

test("correos: quien guardó nuestro texto sin cambiarlo recibe siempre el vigente", () => {
  for (const type of Object.keys(DEFAULT_TEMPLATES) as (keyof typeof DEFAULT_TEMPLATES)[]) {
    const ours = DEFAULT_TEMPLATES[type];
    assert.equal(isOwnText(type, ours), false, type);
    assert.equal(isOwnText(type, { subject: ours.subject, body: `${ours.body}<p>Trae tus exámenes.</p>` }), true, type);
  }
});

test("historial: las fechas se leen y lo repetido se junta", () => {
  const hoy = new Date("2026-12-24T12:00:00-03:00");
  assert.equal(readableSummary("Cierre del 2026-12-30 al 2027-01-02", hoy), "Cierre del 30 de diciembre al 2 de enero de 2027");
  assert.equal(readableSummary("Orden 2026-99-10", hoy), "Orden 2026-99-10");
  const row = (actorName: string, summary: string, id: number) => ({ actorName, summary, action: "x", id });
  const g = groupRepeated([row("Ana", "Cambió el logo", 4), row("Ana", "Cambió el logo", 3), row("Luis", "Cambió el logo", 2), row("Ana", "Cambió el logo", 1)]);
  assert.deepEqual(g.map((x) => [x.row.id, x.first.id, x.times]), [[4, 3, 2], [2, 2, 1], [1, 1, 1]]);
});

test("RUT: avisa si no calza, y deja pasar otros documentos", () => {
  assert.equal(runProblem("12.345.678-5"), null);
  assert.equal(runProblem("123456785"), null);
  assert.match(runProblem("12.345.678-9")!, /último dígito/);
  assert.equal(runProblem("PASAPORTE AB123"), null);
  assert.equal(runProblem(""), null);
});

test("asunto de los correos: se lee sin códigos y se guarda igual que antes", () => {
  for (const n of NOTICES) {
    const { subject, body } = DEFAULT_TEMPLATES[n.type];
    assert.doesNotMatch(withExamples(body, n.type), /[{}]/, `${n.title}: el mensaje usa un dato que no está en la lista`);
    const shown = subjectToRead(subject, n.type);
    assert.doesNotMatch(shown, /[{}]/, `${n.title}: el asunto muestra un código`);
    assert.equal(subjectToSave(shown, n.type), subject, `${n.title}: al guardar cambia el asunto`);
  }
  assert.equal(subjectToRead("Tu cita en {{clinicName}}", "APPOINTMENT_REMINDER"), "Tu cita en [Nombre de la clínica]");
});
