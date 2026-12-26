// Consulta en una sola pantalla: reglas puras (sin base de datos).
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_ATTENTION_TYPES, findDefaultType, specialtiesFor, specialtyFor, suggestType, typeFor, type AttentionTypeDef } from "../src/lib/clinical/attentionTypes";
import { copyPatient, folioOf } from "../src/lib/clinical/attentionCopy";
import { searchDiagnoses } from "../src/lib/clinical/cie10";
import { carryOver } from "../src/lib/clinical/changeType";
import { closureText, emptyClosure, frequencyText, weekdaysFor } from "../src/lib/clinical/closure";
import { displayValue, gestation } from "../src/lib/clinical/fieldText";
import { prescriberStatus } from "../src/lib/prescriptions/prescribers";

const type = (key: string) => findDefaultType(key) as AttentionTypeDef;

test("lo acordado queda escrito: control, sesiones y derivación", () => {
  const base = emptyClosure(30);
  assert.deepEqual(closureText(base), { carePlan: "", referral: "" });
  const single = closureText({ ...base, next: "single", slot: { startAt: "2027-01-11T13:00:00.000Z", boxId: "b" }, notes: "Venir en ayunas." });
  assert.match(single.carePlan, /^Próximo control: lunes, 11 de enero de 2027, 10:00\.\nVenir en ayunas\.$/);
  const plan = closureText({ ...base, next: "plan", every: 3, sessions: [{ startAt: "2027-01-11T13:00:00.000Z", boxId: "b" }, { startAt: "2027-01-14T13:00:00.000Z", boxId: "b" }], techniques: ["Ultrasonido"], objective: "Bajar el dolor" });
  assert.match(plan.carePlan, /^2 sesiones, 2 veces por semana, desde el lunes, 11 de enero/);
  assert.match(plan.carePlan, /Objetivo: Bajar el dolor\nTécnicas y equipos: Ultrasonido\./);
  assert.equal(closureText({ ...base, referTo: "Cardiología", referPriority: "urgente", referReason: "Soplo", referSessions: 4 }).referral, "Se deriva a Cardiología (urgente).\nMotivo: Soplo", "las sesiones solo aplican a quien trabaja por sesiones");
  assert.match(closureText({ ...base, referTo: "Kinesiología", referSessions: 10 }).referral, /Sesiones sugeridas: 10\./);
  // Elegir y arrepentirse no deja nada escrito.
  assert.equal(closureText({ ...base, next: "none", slot: { startAt: "2027-01-11T13:00:00.000Z", boxId: "b" }, notes: "Algo" }).carePlan, "");
  assert.equal(frequencyText(5), "cada 5 días");
});

test("veces por semana: los días quedan repartidos y respetan los que se atiende", () => {
  const week = [1, 2, 3, 4, 5];
  assert.deepEqual(weekdaysFor(2, 1, week), [1, 4]);
  assert.deepEqual(weekdaysFor(3, 1, week), [1, 3, 5]);
  const friday = weekdaysFor(2, 5, week);
  assert.ok(friday[1] === 5 && friday[0] <= 2, "desde el viernes, con al menos 3 días entre una y otra");
  assert.equal(new Set(weekdaysFor(3, 2, week)).size, 3);
  assert.ok(weekdaysFor(3, 2, week).includes(2), "parte el día de la primera sesión");
  assert.deepEqual(weekdaysFor(3, 2, [2, 4]), [2, 4], "si solo atiende dos días, son esos dos");
  assert.deepEqual(weekdaysFor(5, 1, week), week);
});

test("cambiar de tipo no pierde nada: lo que el nuevo no pregunta pasa al texto libre", () => {
  const kine = type("kinesiologia.sesion");
  const medicina = type("medicina.control");
  const number = kine.blocks.flatMap((b) => b.fields).find((f) => f.kind === "scale" || f.kind === "number")!;
  const saved = { sections: { chiefComplaint: "Dolor" }, vitals: { heartRate: "70" }, blocks: { [number.id]: "7" } };
  const change = carryOver(kine, medicina, saved);
  assert.equal(change.problem, null);
  assert.deepEqual(change.moved, [number.label]);
  assert.equal(change.draft.blocks?.[number.id], "", "sale de donde ya no se vería");
  assert.equal(change.draft.sections.anamnesis, `${number.label}: ${displayValue(number, "7")}`);
  assert.equal(change.draft.sections.chiefComplaint, undefined, "lo común a los dos no se toca");
  assert.deepEqual(change.draft.vitals, {});

  // De medicina a uno sin examen ni diagnóstico: todo a la nota, sin pisar lo que ya había.
  const psi = type("psicologia.seguimiento");
  const back = carryOver(medicina, psi, { sections: { anamnesis: "Cuenta que…", diagnosis: "Lumbago" }, vitals: {}, blocks: {} });
  const note = Object.entries(back.draft.blocks ?? {});
  assert.equal(note.length, 1);
  assert.equal(note[0][1], "Historia: Cuenta que…\nDiagnóstico: Lumbago");
  assert.deepEqual(back.draft.sections, { anamnesis: "", diagnosis: "" });

  // Sin nada escrito, no cambia nada; y entre dos de medicina, tampoco.
  assert.deepEqual(carryOver(kine, medicina, { sections: {}, vitals: {}, blocks: {} }), { draft: { sections: {}, vitals: {}, blocks: {} }, moved: [], problem: null });
  assert.deepEqual(carryOver(medicina, type("medicina.primera"), { sections: { diagnosis: "Asma" }, vitals: {}, blocks: {} }).moved, []);
  assert.match(carryOver(medicina, psi, { sections: { anamnesis: "x".repeat(7999) }, vitals: {}, blocks: {} }).problem ?? "", /demasiado texto/);
});

test("quién puede recetar: por profesión; sin profesión anotada se pregunta, no se bloquea", () => {
  const p = (slug: string | null, specialty: string | null = null) => prescriberStatus({ specialty, profession: slug ? { slug, name: slug } : null });
  for (const slug of ["medico", "psiquiatra", "odontologo", "matron"]) assert.equal(p(slug), "yes", slug);
  for (const slug of ["enfermero", "kinesiologo", "nutricionista", "psicologo", "psicopedagogo", "trabajador-social", "terapeuta-ocupacional", "fonoaudiologo", "podologo"]) assert.equal(p(slug), "no", slug);
  assert.equal(p(null, "Médica general"), "yes");
  assert.equal(p(null, "Dermatología"), "yes");
  assert.equal(p(null, "Kinesióloga deportiva"), "no");
  assert.equal(p(null, "Psicóloga clínica"), "no");
  assert.equal(p(null, "Coaching"), "unknown");
  assert.equal(p(null), "unknown");
  assert.equal(prescriberStatus(null), "unknown");
});

test("diagnóstico: se encuentra como se dice, con o sin tildes, por sigla o por código", () => {
  const first = (q: string) => searchDiagnoses(q)[0]?.code;
  assert.equal(first("hipertension"), first("Hipertensión"));
  assert.match(first("hipertension") ?? "", /^I1/);
  assert.ok(searchDiagnoses("I10").some((d) => d.code === "I10"));
  assert.deepEqual(searchDiagnoses("zzzzqqq"), []);
  assert.ok(searchDiagnoses("dolor").length <= 7, "nunca una lista larguísima");
});

test("enfermería y trabajo social tienen su propia ficha", () => {
  assert.equal(specialtyFor("enfermero"), "enfermeria");
  assert.equal(specialtyFor(null, "Enfermera universitaria"), "enfermeria");
  assert.equal(specialtyFor("trabajador-social"), "trabajo-social");
  assert.equal(specialtyFor(null, "Asistente social"), "trabajo-social");
  assert.ok(findDefaultType("enfermeria.medicamento")?.blocks.some((b) => b.fields.some((f) => f.id === "enf.lot")), "el lote de lo administrado queda anotado");
});

test("quien es médico o médica con otra especialidad parte con su ficha y conserva las de medicina", () => {
  assert.deepEqual(specialtiesFor("medico", "Dermatología"), ["dermo", "medicina"]);
  assert.deepEqual(specialtiesFor("medico", "Ginecología y obstetricia"), ["matroneria", "medicina"]);
  assert.deepEqual(specialtiesFor("medico", "Medicina familiar"), ["medicina"]);
  assert.deepEqual(specialtiesFor("psiquiatra", null), ["medicina"]);
  assert.deepEqual(specialtiesFor("matrona", null), ["matroneria"]);
  assert.deepEqual(specialtiesFor("podologo", null), ["dermo"]);
  const control = findDefaultType("dermo.control")!;
  assert.equal(typeFor(control, "medico").classicStages, true, "con historia, examen y diagnóstico");
  assert.equal(typeFor(control, "podologo").classicStages, undefined);
  // Quien antes usaba la ficha general recibe la de su especialidad.
  const types = [control, findDefaultType("medicina.control")!];
  assert.equal(suggestType(types, { previousVisits: 3, lastTypeKey: "medicina.control", specialty: "dermo" }), "dermo.control");
  assert.equal(suggestType(types, { previousVisits: 3, lastTypeKey: "medicina.control", specialty: "medicina" }), "medicina.control");
});

test("ginecología parte por el control ginecológico, salvo que venga por su embarazo", () => {
  const gine = DEFAULT_ATTENTION_TYPES.filter((t) => t.specialty === "matroneria");
  const prenatal = gine.find((t) => t.kind === "first")!;
  assert.equal(suggestType(gine, { previousVisits: 0, specialty: "matroneria" }), "matroneria.ginecologico");
  assert.equal(suggestType(gine, { previousVisits: 4, lastTypeKey: "medicina.control", specialty: "matroneria" }), "matroneria.ginecologico");
  assert.equal(suggestType(gine, { previousVisits: 1, lastTypeKey: prenatal.key, specialty: "matroneria" }), "matroneria.control");
  assert.equal(suggestType(gine, { previousVisits: 5, lastTypeKey: "matroneria.control", specialty: "matroneria" }), "matroneria.control");
});

test("embarazo: semanas y fecha probable de parto desde la última regla", () => {
  assert.deepEqual(gestation("2026-10-01", new Date(2026, 11, 24)), { weeks: 12, days: 0, due: "2027-07-08" });
  assert.equal(gestation("2025-01-01", new Date(2026, 11, 24)), null, "una fecha que no calza no inventa semanas");
  assert.equal(gestation("2027-01-01", new Date(2026, 11, 24)), null);
  assert.equal(gestation(""), null);
});

test("cada ficha muestra pocas preguntas al partir; el resto queda a un toque", () => {
  for (const def of DEFAULT_ATTENTION_TYPES) {
    const visible = def.blocks.flatMap((b) => b.fields).filter((f) => !f.more && !f.showIf).length;
    assert.ok(visible <= 22, `${def.key} muestra ${visible}`);
  }
});

test("lo que se mide o se pregunta cada vez nunca se copia de la visita anterior", () => {
  const fresh = new Map(DEFAULT_ATTENTION_TYPES.flatMap((d) => d.blocks.flatMap((b) => b.fields.map((f) => [f.id, f.fresh === true] as const))));
  for (const id of ["pain.eva", "body.weight", "psi.risk"]) assert.equal(fresh.get(id), true, id);
  for (const id of ["body.height"]) assert.notEqual(fresh.get(id), true, id);
});

test("el documento identifica a la persona como pide el reglamento", () => {
  const p = copyPatient({ id: "clx0000000abcd1234", run: "1-9", gender: null, occupation: "Profesora", healthInsurance: "Fonasa B", legalGuardianName: "Ana Soto", legalGuardianRun: "2-7" }, "Eva Soto", 9);
  assert.deepEqual([p.record, p.occupation, p.healthInsurance, p.guardian], [folioOf("clx0000000abcd1234"), "Profesora", "Fonasa B", "Ana Soto, RUN 2-7"]);
  assert.equal(copyPatient({ id: "clx0000000abcd1234", run: "1-9", gender: null }, "Eva Soto", 40).guardian, null);
});
