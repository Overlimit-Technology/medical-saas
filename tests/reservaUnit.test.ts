import { BOOKED_ONLINE, FROM_INBOX, FROM_WAITLIST, fromBudget, visitNote, visitReason } from "../src/lib/agenda/visitNote";
import assert from "node:assert/strict";
import test from "node:test";
import { areaOf, areasIn, treatmentsFor } from "../src/lib/booking/areas";
import { blocksOn, describeOwn, readOwnHours } from "../src/lib/clinic/ownHours";
import { afterResponse } from "../src/server/http/afterResponse";
import { outsideOf, worksAt } from "../src/presentation/agenda/nueva/time";

const day = (open: string, close: string) => ({ open, close });
const TUESDAY = "2027-01-05";
const FRIDAY = "2027-01-08";
const only = (days: number[], hours = day("09:00", "18:00")) => [0, 1, 2, 3, 4, 5, 6].map((d) => (days.includes(d) ? hours : null));

test("cada profesional queda en su atención: la especialidad separa a los médicos, no a los psicólogos", () => {
  assert.deepEqual(areaOf({ profession: { name: "Kinesiólogo(a)", slug: "kinesiologo" }, specialty: "Deportiva" }), { key: "kinesiologo", name: "Kinesiología" });
  assert.deepEqual(areaOf({ profession: { name: "Médico", slug: "medico" }, specialty: "Dermatología" }), { key: "medico-dermatologia", name: "Dermatología" });
  assert.deepEqual(areaOf({ profession: { name: "Médico", slug: "medico" }, specialty: "Medicina general" }), { key: "medico", name: "Medicina general" });
  assert.deepEqual(areaOf({ profession: { name: "Psicólogo(a)", slug: "psicologo" }, specialty: "Infantil" }), { key: "psicologo", name: "Psicología" });
  assert.deepEqual(areaOf(null), { key: "general", name: "Atención general" });
});

test("las atenciones salen una vez, por nombre, con su gente", () => {
  const person = (id: string, slug: string) => ({ id, area: areaOf({ profession: { name: slug, slug } }) });
  const areas = areasIn([person("a", "psicologo"), person("b", "kinesiologo"), person("c", "psicologo")]);
  assert.deepEqual(areas.map((a) => [a.name, a.people.map((p) => p.id)]), [["Kinesiología", ["b"]], ["Psicología", ["a", "c"]]]);
});

test("un tratamiento sin dueño, o de alguien que ya no está, sirve para cualquiera", () => {
  const items = [{ id: "1", area: "kinesiologo" }, { id: "2", area: null }, { id: "3", area: "podologo" }, { id: "4", area: "psicologo" }];
  assert.deepEqual(treatmentsFor(items, "kinesiologo", ["kinesiologo", "psicologo"]).map((t) => t.id), ["1", "2", "3"]);
  assert.equal(treatmentsFor(items, null, ["kinesiologo"]).length, 4);
});

test("horario propio: manda el más corto entre el de la clínica y el suyo, y el descanso parte el día en dos", () => {
  const own = readOwnHours({ week: only([2, 4]), pause: day("13:00", "14:00") });
  assert.ok(own);
  assert.deepEqual(blocksOn(day("10:00", "20:00"), own, TUESDAY), [day("10:00", "13:00"), day("14:00", "18:00")]);
  assert.deepEqual(blocksOn(day("10:00", "20:00"), own, FRIDAY), []);
  assert.deepEqual(blocksOn(null, own, TUESDAY), [], "si la clínica está cerrada, nadie atiende");
  assert.deepEqual(blocksOn(day("10:00", "20:00"), null, FRIDAY), [day("10:00", "20:00")], "sin horario propio vale el de la clínica");
  assert.deepEqual(blocksOn(day("08:00", "12:00"), own, TUESDAY), [day("09:00", "12:00")], "un descanso fuera de la jornada no la parte");
  assert.match(describeOwn(own), /martes y jueves de 09:00 a 18:00, con descanso de 13:00 a 14:00/);
});

test("un horario propio mal escrito no se guarda", () => {
  assert.equal(readOwnHours(null), null);
  assert.equal(readOwnHours({ week: "siempre" }), null);
  assert.equal(readOwnHours({ week: only([]) }), null, "sin ningún día no es un horario");
  assert.equal(readOwnHours({ week: only([1]), pause: { open: "14:00", close: "13:00" } })?.pause, null);
});

test("la agenda apaga lo que queda fuera de su horario", () => {
  const own = readOwnHours({ week: only([2]), pause: day("13:00", "14:00") });
  const ctx = { week: Array.from({ length: 7 }, () => day("08:00", "20:00")) };
  assert.deepEqual(worksAt(ctx, own, TUESDAY), [[540, 780], [840, 1080]]);
  assert.deepEqual(outsideOf(worksAt(ctx, own, TUESDAY), 480, 1200), [[480, 540], [780, 840], [1080, 1200]]);
  assert.deepEqual(outsideOf([], 480, 1200), [[480, 1200]], "un día que no atiende queda apagado entero");
  assert.deepEqual(outsideOf([[480, 1200]], 480, 1200), []);
});

test("un trabajo después de responder no bota la respuesta y Vercel lo espera", async () => {
  const key = Symbol.for("@vercel/request-context");
  const holder = globalThis as unknown as Record<symbol, unknown>;
  const before = holder[key];
  const waited: Promise<unknown>[] = [];
  holder[key] = { get: () => ({ waitUntil: (p: Promise<unknown>) => waited.push(p) }) };
  try {
    let done = false;
    afterResponse(async () => {
      await new Promise((r) => setTimeout(r, 5));
      done = true;
    });
    assert.equal(done, false, "no demora a quien espera la respuesta");
    assert.equal(waited.length, 1);
    await waited[0];
    assert.equal(done, true);
  } finally {
    holder[key] = before;
  }
});

test("las notas que escribe la app no llegan al motivo de la consulta", () => {
  for (const note of ["Reserva online. Pendiente de confirmacion por recepcion.", "Reserva online. Pendiente de confirmación por recepción.", BOOKED_ONLINE, FROM_WAITLIST, FROM_INBOX, fromBudget(12), "[demo]", "  ", null]) {
    assert.equal(visitReason(note), null, String(note));
  }
  assert.equal(visitReason("Dolor de rodilla hace 2 semanas"), "Dolor de rodilla hace 2 semanas");
  assert.equal(visitReason(`Dolor de rodilla. ${BOOKED_ONLINE}`), "Dolor de rodilla.");
  assert.equal(visitNote("Reserva online. Pendiente de confirmación por recepción."), BOOKED_ONLINE);
  assert.equal(visitNote("Sesión grupal: Yoga. Reserva online, pendiente de confirmación por recepción."), `Sesión grupal: Yoga. ${BOOKED_ONLINE}`);
});
