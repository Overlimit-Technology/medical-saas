// Segmentación de pacientes en Contactos (D-211): reglas, esquema de la API y lectura contra la base.
// Ejecutar: npm run test:segmentacion   (la última prueba lee la base de DATABASE_URL; se salta si no responde)
import assert from "node:assert/strict";
import test from "node:test";
import {
  activeFilterCount,
  ageFrom,
  birthdayMonthFor,
  BUILTIN_LISTS,
  hasPatientFilters,
  matchesContact,
  sexOf,
  type ContactDTO,
  type PatientSegment,
} from "../src/lib/crm/contacts";
import { contactFiltersSchema } from "../src/app/api/crm/schemas";

const NOW = new Date("2026-12-04T15:00:00Z");

function contact(over: Omit<Partial<ContactDTO>, "segment"> & { segment?: Partial<PatientSegment> | null } = {}): ContactDTO {
  const { segment, ...rest } = over;
  return {
    key: "patient:p1",
    kind: "patient",
    leadId: null,
    patientId: "p1",
    name: "Ana Pérez",
    phone: "+56912345678",
    email: "ana@correo.cl",
    tags: [],
    consent: true,
    consentAt: null,
    channels: {},
    lifecycle: "paciente",
    score: 0,
    tier: "fria",
    lastTouchAt: null,
    createdAt: "2026-01-01T00:00:00Z",
    channel: null,
    stage: null,
    visits: 2,
    lastVisitAt: null,
    nextVisitAt: null,
    followUpDate: null,
    dup: [],
    fields: {},
    ...rest,
    segment:
      segment === null
        ? null
        : { age: 34, sex: "F", city: "Ñuñoa", birthMonth: 12, noShows12m: 0, paid12m: 120_000, ...(segment ?? {}) },
  } as ContactDTO;
}

test("sexo: acepta las formas guardadas en la ficha", () => {
  assert.equal(sexOf("Femenino"), "F");
  assert.equal(sexOf("female"), "F");
  assert.equal(sexOf("Masculino"), "M");
  assert.equal(sexOf("male"), "M");
  assert.equal(sexOf("Otro"), "O");
  assert.equal(sexOf(""), null);
  assert.equal(sexOf(null), null);
});

test("edad: cumplida al día, sin fecha o con fecha imposible queda vacía", () => {
  assert.equal(ageFrom(new Date("1990-12-04T00:00:00Z"), NOW), 36, "el día del cumpleaños ya cumple");
  assert.equal(ageFrom(new Date("1990-12-05T00:00:00Z"), NOW), 35, "un día antes todavía no");
  assert.equal(ageFrom(null, NOW), null);
  assert.equal(ageFrom("no-es-fecha", NOW), null);
  assert.equal(ageFrom(new Date("2030-01-01T00:00:00Z"), NOW), null);
});

test("cumpleaños 'este mes' usa el mes de Chile", () => {
  assert.equal(birthdayMonthFor(0, new Date("2026-12-01T02:00:00Z")), 11, "a las 23:00 del 30 de noviembre en Chile sigue siendo noviembre");
  assert.equal(birthdayMonthFor(0, NOW), 12);
  assert.equal(birthdayMonthFor(3, NOW), 3);
});

test("filtros de paciente: dejan fuera a los interesados", () => {
  const lead = contact({ key: "lead:l1", kind: "lead", leadId: "l1", patientId: null, segment: null });
  assert.equal(matchesContact(lead, {}, NOW), true);
  assert.equal(matchesContact(lead, { sex: "F" }, NOW), false);
  assert.equal(hasPatientFilters({ sex: "" }), false);
  assert.equal(hasPatientFilters({ birthdayMonth: 0 }), true, "el mes 0 (este mes) cuenta como filtro");
});

test("filtros de paciente: edad, sexo, comuna sin tildes, cumpleaños, asistencia, pagos y próxima cita", () => {
  const c = contact();
  assert.equal(matchesContact(c, { ageMin: 30, ageMax: 40 }, NOW), true);
  assert.equal(matchesContact(c, { ageMin: 35 }, NOW), false);
  assert.equal(matchesContact(contact({ segment: { age: null } }), { ageMax: 99 }, NOW), false, "sin fecha de nacimiento no entra a un rango");
  assert.equal(matchesContact(c, { sex: "M" }, NOW), false);
  assert.equal(matchesContact(c, { city: "nunoa" }, NOW), true);
  assert.equal(matchesContact(c, { city: "Providencia" }, NOW), false);
  assert.equal(matchesContact(c, { birthdayMonth: 0 }, NOW), true);
  assert.equal(matchesContact(c, { birthdayMonth: 6 }, NOW), false);
  assert.equal(matchesContact(c, { minVisits: 3 }, NOW), false);
  assert.equal(matchesContact(c, { minNoShows: 1 }, NOW), false);
  assert.equal(matchesContact(contact({ segment: { noShows12m: 2 } }), { minNoShows: 1 }, NOW), true);
  assert.equal(matchesContact(c, { minPaid: 100_000 }, NOW), true);
  assert.equal(matchesContact(c, { minPaid: 300_000 }, NOW), false);
  assert.equal(matchesContact(c, { upcoming: "no" }, NOW), true);
  assert.equal(matchesContact(contact({ nextVisitAt: "2026-12-10T13:00:00Z" }), { upcoming: "no" }, NOW), false);
  assert.equal(matchesContact(contact({ nextVisitAt: "2026-12-10T13:00:00Z" }), { upcoming: "yes" }, NOW), true);
});

test("el contador de filtros incluye los de paciente", () => {
  assert.equal(activeFilterCount({ ageMin: 20, ageMax: 30, sex: "F", birthdayMonth: 0 }), 3);
});

test("listas incluidas nuevas funcionan con un paciente de ejemplo", () => {
  const byId = (id: string) => BUILTIN_LISTS.find((l) => l.id === id)!.filters;
  assert.equal(matchesContact(contact(), byId("cumpleanos"), NOW), true);
  assert.equal(matchesContact(contact({ segment: { noShows12m: 1 } }), byId("inasistentes"), NOW), true);
  assert.equal(matchesContact(contact({ lifecycle: "recurrente" }), byId("sin-proxima"), NOW), true);
});

test("la API acepta los filtros nuevos al guardar una lista y rechaza valores raros", () => {
  assert.equal(contactFiltersSchema.safeParse({ kind: "patient", ageMin: 18, ageMax: 65, sex: "F", city: "Ñuñoa", birthdayMonth: 0, minVisits: 2, minNoShows: 1, minPaid: 50000, upcoming: "no" }).success, true);
  assert.equal(contactFiltersSchema.safeParse({ sex: "X" }).success, false);
  assert.equal(contactFiltersSchema.safeParse({ birthdayMonth: 13 }).success, false);
  assert.equal(contactFiltersSchema.safeParse({ ageMin: -1 }).success, false);
  assert.equal(contactFiltersSchema.safeParse({ diagnostico: "x" }).success, false, "no se aceptan claves desconocidas");
});

test("contra la base: los pacientes traen segmento y los interesados no", async (t) => {
  const { prisma } = await import("../src/lib/prisma");
  const { ContactsService } = await import("../src/server/crm/ContactsService");
  const clinic = await prisma.clinic.findFirst({ where: { patients: { some: {} } }, select: { id: true } }).catch(() => null);
  if (!clinic) {
    t.skip("sin base o sin pacientes");
    return;
  }
  const data = await ContactsService.list({ userId: "test", role: "ADMIN", permissions: ["PATIENTS", "LEADS"], isSuperAdmin: false, clinicId: clinic.id });
  const patients = data.contacts.filter((c) => c.kind === "patient");
  assert.ok(patients.length > 0);
  for (const c of patients) {
    assert.ok(c.segment, "cada paciente trae su segmento");
    assert.equal(typeof c.segment!.paid12m, "number");
    assert.ok(!("birthDate" in c.segment!), "no se entrega la fecha de nacimiento completa");
  }
  for (const c of data.contacts.filter((x) => x.kind === "lead")) assert.equal(c.segment, null);
  assert.ok(Array.isArray(data.cities));

  // Sin permiso de pacientes no hay segmentos ni comunas.
  const noPatients = await ContactsService.list({ userId: "test", role: "SECRETARY", permissions: ["LEADS"], isSuperAdmin: false, clinicId: clinic.id });
  assert.equal(noPatients.contacts.filter((c) => c.kind === "patient").length, 0);
  assert.deepEqual(noPatients.cities, []);
  await prisma.$disconnect();
});
