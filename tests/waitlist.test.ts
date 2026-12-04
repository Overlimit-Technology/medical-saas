// PA16: lista de espera. Corre contra la base de desarrollo en MediGest Centro con pacientes de prueba propios
// (con correo, para capturar el enlace de la oferta en un envío simulado); borra todo lo que crea.
import assert from "node:assert/strict";
import { after, before, test, beforeEach } from "node:test";
import { prisma } from "../src/lib/prisma";
import { addDaysToDateString, chileDateString, chileLocalToDate } from "../src/lib/chileTime";
import { setMessagingDepsForTests } from "../src/server/messaging/MessagingService";
import { BookingService } from "../src/server/booking/BookingService";
import { AppointmentsService } from "../src/server/appointments/AppointmentsService";
import { WaitlistError, WaitlistService, entryMatches, slotKeyOf } from "../src/server/waitlist/WaitlistService";
import { closeBusForTests } from "../src/server/realtime/bus";

const CENTRO = "seed_cm_clinic_centro";
const DOCTOR = "seed_cm_usr_doc_general";
const BOX = "seed_cm_box_ctro_1";
const BASE_URL = process.env.BASE_URL ?? "http://localhost:3100";
const stamp = Date.now();
const patients: string[] = [];
const appts: string[] = [];
const mail: Array<{ to: string; text: string }> = [];

async function newPatient(n: number) {
  const r = Math.floor(Math.random() * 1e8);
  const p = await prisma.patient.create({
    data: { clinicId: CENTRO, firstName: `Espera${n}`, lastName: `Prueba ${r}`, run: `${r}-K`, runNormalized: `${r}K${stamp}${n}`, email: `espera${n}.${stamp}@medigest.test` },
  });
  patients.push(p.id);
  return p;
}

/** Una hora libre del profesional varios días adelante (para no chocar con datos del seed). */
async function freeSlot(daysAhead: number) {
  const clinic = await BookingService.clinicById(CENTRO);
  const slots = await BookingService.computeSlots(prisma, clinic, { doctorId: DOCTOR, fromDate: addDaysToDateString(chileDateString(new Date()), daysAhead), days: 3 });
  assert.ok(slots.length, "hay horas libres");
  const s = slots[Math.floor(slots.length / 2)];
  return { startAt: new Date(s.startAt), endAt: new Date(s.endAt), date: s.date };
}

async function bookAndCancel(owner: string, slot: { startAt: Date; endAt: Date }) {
  const a = await prisma.appointment.create({ data: { clinicId: CENTRO, patientId: owner, doctorId: DOCTOR, boxId: BOX, startAt: slot.startAt, endAt: slot.endAt, notes: "Prueba PA16" } });
  appts.push(a.id);
  await AppointmentsService.cancel(a.id, CENTRO, "prueba", "Prueba PA16");
  return a;
}

const tokenFor = (email: string) => {
  const m = [...mail].reverse().find((x) => x.to === email)?.text.match(/\/lista-espera\/([A-Za-z0-9_-]+)/);
  assert.ok(m, `llegó la oferta a ${email}`);
  return m[1];
};

before(() => {
  setMessagingDepsForTests({
    sendEmail: async (input) => {
      mail.push({ to: input.to, text: input.text });
      return { ok: true, messageId: `m${mail.length}` };
    },
  });
});

// Cada prueba parte sin inscripciones vivas de las anteriores (los rangos de fechas pueden cruzarse).
beforeEach(async () => {
  if (patients.length) await prisma.waitlistEntry.updateMany({ where: { patientId: { in: patients }, status: { in: ["ACTIVE", "OFFERED"] } }, data: { status: "CANCELLED" } });
});

after(async () => {
  setMessagingDepsForTests(null);
  const created = await prisma.appointment.findMany({ where: { clinicId: CENTRO, OR: [{ patientId: { in: patients } }, { id: { in: appts } }] }, select: { id: true } });
  await prisma.internalAlert.deleteMany({ where: { clinicId: CENTRO, referenceId: { in: created.map((a) => a.id) } } }).catch(() => undefined);
  await prisma.waitlistEntry.deleteMany({ where: { patientId: { in: patients } } });
  await prisma.appointment.deleteMany({ where: { id: { in: created.map((a) => a.id) } } });
  await prisma.outboundMessage.deleteMany({ where: { clinicId: CENTRO, patientId: { in: patients } } });
  await prisma.patient.deleteMany({ where: { id: { in: patients } } });
  await closeBusForTests();
  await prisma.$disconnect();
});

// ---------- Unitarias ----------

test("calce: profesional, rango de fechas y mañana/tarde (hora de Chile)", () => {
  const base = { doctorId: null, fromDate: "2026-12-10", toDate: "2026-12-12", timePreference: "any", status: "ACTIVE" };
  const morning = { doctorId: "d1", startAt: chileLocalToDate("2026-12-11", "10:00") };
  const afternoon = { doctorId: "d1", startAt: chileLocalToDate("2026-12-11", "15:30") };
  assert.equal(entryMatches(base, morning), true);
  assert.equal(entryMatches({ ...base, doctorId: "d2" }, morning), false);
  assert.equal(entryMatches({ ...base, doctorId: "d1" }, morning), true);
  assert.equal(entryMatches({ ...base, timePreference: "morning" }, afternoon), false);
  assert.equal(entryMatches({ ...base, timePreference: "afternoon" }, afternoon), true);
  assert.equal(entryMatches(base, { doctorId: "d1", startAt: chileLocalToDate("2026-12-13", "10:00") }), false);
  assert.equal(entryMatches({ ...base, status: "BOOKED" }, morning), false);
});

// ---------- Contra la base ----------

test("cancelar ofrece el cupo al grupo; aceptación concurrente: gana uno y al otro le aparece «ya fue tomada»", async () => {
  const slot = await freeSlot(8);
  const owner = await newPatient(0);
  const [a, b, c] = [await newPatient(1), await newPatient(2), await newPatient(3)];
  const range = { fromDate: slot.date, toDate: addDaysToDateString(slot.date, 2) };
  await WaitlistService.add({ clinicId: CENTRO, patientId: a.id, ...range, priority: 0 });
  await WaitlistService.add({ clinicId: CENTRO, patientId: b.id, doctorId: DOCTOR, ...range, priority: 2 });
  await WaitlistService.add({ clinicId: CENTRO, patientId: c.id, ...range });
  // Duplicado: 409.
  await assert.rejects(WaitlistService.add({ clinicId: CENTRO, patientId: a.id, ...range }), (e: unknown) => e instanceof WaitlistError && e.status === 409);

  await bookAndCancel(owner.id, slot);
  const key = slotKeyOf({ clinicId: CENTRO, doctorId: DOCTOR, startAt: slot.startAt });
  const offers = await prisma.waitlistOffer.findMany({ where: { slotKey: key }, include: { entry: true }, orderBy: { createdAt: "asc" } });
  assert.equal(offers.length, 3, "se ofrece al grupo de 3");
  assert.equal(offers[0].entry.patientId, b.id, "primero la prioridad alta");
  assert.ok(offers.every((o) => o.status === "PENDING"));
  const minutes = (offers[0].expiresAt.getTime() - offers[0].createdAt.getTime()) / 60_000;
  assert.ok(minutes > 28 && minutes <= 31, `vence en 30 min (${minutes})`);

  const tA = tokenFor(a.email!);
  const tB = tokenFor(b.email!);
  const results = await Promise.allSettled([WaitlistService.accept(tA), WaitlistService.accept(tB)]);
  const ok = results.filter((r) => r.status === "fulfilled");
  const ko = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
  assert.equal(ok.length, 1, "gana uno");
  assert.equal(ko.length, 1);
  assert.ok(ko[0].reason instanceof WaitlistError && ko[0].reason.status === 409);
  assert.match(ko[0].reason.message, /ya fue tomada/);

  const after = await prisma.waitlistOffer.findMany({ where: { slotKey: key } });
  assert.equal(after.filter((o) => o.status === "ACCEPTED").length, 1);
  assert.equal(after.filter((o) => o.status === "PENDING").length, 0, "las demás quedan como tomadas");
  const booked = await prisma.appointment.findFirstOrThrow({ where: { id: after.find((o) => o.status === "ACCEPTED")!.appointmentId! } });
  assert.equal(booked.startAt.getTime(), slot.startAt.getTime());
  assert.equal(booked.status, "CONFIRMED");
  const loser = after.find((o) => o.status === "TAKEN")!;
  const loserEntry = await prisma.waitlistEntry.findUniqueOrThrow({ where: { id: loser.entryId } });
  assert.equal(loserEntry.status, "ACTIVE", "quien no alcanzó sigue en la lista");
  // La página pública dice «ya fue tomada».
  const view = await WaitlistService.publicOffer(tokenFor(c.email!));
  assert.equal(view.state, "taken");
  // Indicador de cupos recuperados.
  assert.ok((await WaitlistService.list(CENTRO)).recovered30d >= 1);
});

test("al vencer la oferta pasa al grupo siguiente; no se ofrece a quien ya tiene cita a esa hora", async () => {
  const slot = await freeSlot(11);
  const owner = await newPatient(10);
  const range = { fromDate: slot.date, toDate: slot.date };
  const group = [] as Array<{ id: string; email: string | null }>;
  for (let i = 11; i <= 14; i++) {
    const p = await newPatient(i);
    group.push(p);
    await WaitlistService.add({ clinicId: CENTRO, patientId: p.id, doctorId: DOCTOR, ...range });
  }
  // El quinto ya tiene otra cita a esa hora (con otro box): queda fuera.
  const busy = await newPatient(15);
  await WaitlistService.add({ clinicId: CENTRO, patientId: busy.id, ...range, priority: 2 });
  const otherDoctor = await prisma.user.findFirst({ where: { id: { not: DOCTOR }, role: "DOCTOR", clinicMemberships: { some: { clinicId: CENTRO, status: "ACTIVE" } } }, select: { id: true } });
  const otherBox = await prisma.box.findFirst({ where: { clinicId: CENTRO, id: { not: BOX }, isActive: true }, select: { id: true } });
  assert.ok(otherDoctor && otherBox, "el seed tiene otro profesional y otro box");
  const clash = await prisma.appointment.create({ data: { clinicId: CENTRO, patientId: busy.id, doctorId: otherDoctor.id, boxId: otherBox.id, startAt: slot.startAt, endAt: slot.endAt, notes: "Prueba PA16" } });
  appts.push(clash.id);

  await bookAndCancel(owner.id, slot);
  const key = slotKeyOf({ clinicId: CENTRO, doctorId: DOCTOR, startAt: slot.startAt });
  const first = await prisma.waitlistOffer.findMany({ where: { slotKey: key }, include: { entry: true } });
  assert.equal(first.length, 3);
  assert.ok(!first.some((o) => o.entry.patientId === busy.id), "no se ofrece a quien ya tiene cita a esa hora");

  // Uno rechaza: sigue en la lista para otros cupos.
  const declined = first[0];
  await WaitlistService.decline(tokenFor(group.find((g) => g.id === declined.entry.patientId)!.email!));
  assert.equal((await prisma.waitlistEntry.findUniqueOrThrow({ where: { id: declined.entryId } })).status, "ACTIVE");

  // Vencen las ofertas: el cron pasa al siguiente.
  const later = new Date(first[0].expiresAt.getTime() + 60_000);
  const r = await WaitlistService.sweep(later, CENTRO);
  assert.ok(r.expiredOffers >= 2);
  const second = await prisma.waitlistOffer.findMany({ where: { slotKey: key, round: 2 }, include: { entry: true } });
  assert.equal(second.length, 1, "queda uno sin ofrecer");
  assert.ok(!first.some((o) => o.entryId === second[0].entryId), "a otra persona");
  // Una oferta vencida ya no se puede aceptar.
  const expiredOwner = group.find((g) => g.id === first[1].entry.patientId)!;
  await assert.rejects(WaitlistService.accept(tokenFor(expiredOwner.email!).replace(/^/, "")), (e: unknown) => e instanceof WaitlistError && e.status === 409);
});

test("cupo que dejó de ser válido: si recepción vuelve a agendar esa hora, la oferta no se puede tomar", async () => {
  const slot = await freeSlot(14);
  const owner = await newPatient(20);
  const p = await newPatient(21);
  await WaitlistService.add({ clinicId: CENTRO, patientId: p.id, doctorId: DOCTOR, fromDate: slot.date, toDate: slot.date });
  await bookAndCancel(owner.id, slot);
  const token = tokenFor(p.email!);
  const retaken = await prisma.appointment.create({ data: { clinicId: CENTRO, patientId: owner.id, doctorId: DOCTOR, boxId: BOX, startAt: slot.startAt, endAt: slot.endAt, notes: "Prueba PA16" } });
  appts.push(retaken.id);
  await assert.rejects(WaitlistService.accept(token), (e: unknown) => e instanceof WaitlistError && e.status === 409);
});

test("HTTP: aceptar por la ruta pública; la lista requiere sesión", async (t) => {
  const alive = await fetch(`${BASE_URL}/api/auth/me`).then(() => true).catch(() => false);
  if (!alive) return t.skip(`sin servidor en ${BASE_URL}`);
  assert.equal((await fetch(`${BASE_URL}/api/waitlist`)).status, 401);
  const slot = await freeSlot(17);
  const owner = await newPatient(30);
  const p = await newPatient(31);
  await WaitlistService.add({ clinicId: CENTRO, patientId: p.id, fromDate: slot.date, toDate: slot.date });
  await bookAndCancel(owner.id, slot);
  const token = tokenFor(p.email!);
  const post = (tk: string, body: unknown) => fetch(`${BASE_URL}/api/public/waitlist/offers/${tk}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  assert.equal((await post(token, { action: "borrar" })).status, 400);
  assert.equal((await post(`${token}x`, { action: "accept" })).status, 404);
  const ok = await post(token, { action: "accept" });
  assert.equal(ok.status, 200, await ok.clone().text());
  const page = await fetch(`${BASE_URL}/lista-espera/${token}`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /es tuya|Listo/);
});
