// IA05: armado del resumen clínico de un vistazo (sin IA). Unitarias: alertas, diagnósticos sin repetir, medicamentos,
// última evolución, historial largo y paciente sin datos.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildClinicalSnapshot, splitItems, SNAPSHOT_LIMITS, type SnapshotVisit } from "../src/lib/clinical/clinicalSnapshot";

const visit = (i: number, patch: Partial<SnapshotVisit> = {}): SnapshotVisit => ({
  id: `v${i}`,
  date: new Date(Date.UTC(2026, 10, 30 - i)).toISOString(),
  professional: "Dra. Prueba",
  attention: "Consulta",
  chiefComplaint: "",
  diagnosis: "",
  evolution: "",
  prescription: "",
  indications: "",
  carePlan: "",
  referral: "",
  ...patch,
});
const emptyBg = { allergies: "", diseases: "", medications: "", surgeries: "", updatedAt: null };

test("paciente sin datos: resumen vacío", () => {
  const s = buildClinicalSnapshot({ background: emptyBg, visits: [], plans: [], exams: [] });
  assert.equal(s.empty, true);
  assert.equal(s.lastEvolution, null);
});

test("alergias y alertas: sin «niega» ni «no», con exámenes fuera de rango", () => {
  const s = buildClinicalSnapshot({
    background: { ...emptyBg, allergies: "Penicilina\n- Látex", diseases: "No refiere" },
    visits: [],
    plans: [],
    exams: [
      {
        id: "e1",
        number: 3,
        status: "RESULT_RECEIVED",
        statusLabel: "Resultado recibido",
        createdAt: "2026-11-01T00:00:00Z",
        items: ["Hemograma"],
        outOfRange: true,
        partial: false,
      },
    ],
  });
  assert.deepEqual(
    s.alerts.map((a) => a.text),
    ["Penicilina", "Látex", "Orden N.º 3: valores fuera de rango"],
  );
  assert.equal(buildClinicalSnapshot({ background: { ...emptyBg, allergies: "Niega alergias" }, visits: [], plans: [], exams: [] }).alerts.length, 0);
});

test("diagnósticos sin repetir, del más reciente, y medicamentos de antecedentes y la última receta", () => {
  const s = buildClinicalSnapshot({
    background: { ...emptyBg, medications: "Losartán 50 mg; Metformina 850 mg" },
    visits: [
      visit(0, { diagnosis: "Lumbago mecánico", prescription: "Paracetamol 1 g\nMetformina 850 mg", evolution: "Mejor" }),
      visit(1, { diagnosis: "lumbago  mecánico" }),
      visit(2, { diagnosis: "Hipertensión", prescription: "Otro antiguo" }),
    ],
    plans: [{ name: "Kinesiología", done: 3, total: 10 }],
    exams: [],
  });
  assert.deepEqual(
    s.diagnoses.map((d) => [d.text, d.times]),
    [
      ["Lumbago mecánico", 2],
      ["Hipertensión", 1],
    ],
  );
  assert.deepEqual(
    s.medications.map((m) => m.text),
    ["Losartán 50 mg", "Metformina 850 mg", "Paracetamol 1 g"],
  );
  assert.equal(s.lastEvolution?.visitId, "v0");
  assert.equal(s.treatments.length, 1);
  assert.equal(s.empty, false);
});

test("historial largo: límites y cuenta total", () => {
  const visits = Array.from({ length: 150 }, (_, i) => visit(i, { diagnosis: `Diagnóstico ${i}` }));
  const s = buildClinicalSnapshot({ background: emptyBg, visits, plans: [], exams: [] });
  assert.equal(s.diagnoses.length, SNAPSHOT_LIMITS.diagnoses);
  assert.equal(s.visitsCount, 150);
  assert.equal(s.diagnoses[0].text, "Diagnóstico 0");
});

test("separar ítems", () => {
  assert.deepEqual(splitItems("a1; b2\n• c3\n- d4\n x"), ["a1", "b2", "c3", "d4"]);
});
