// Rediseño fase 4 · Quién abre la ficha de quién en la sala (con base de datos).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { hashPassword } from "../src/lib/password";
import { verifyPinOf } from "../src/server/clinical/clinicalPin";
import { SalaAccess, SalaError, kinesOf } from "../src/server/sala/SalaAccess";
import { SalaFicha } from "../src/server/sala/SalaFicha";
import { signSala, verifySala } from "../src/server/sala/salaSession";
import { encryptField } from "../src/server/security/fieldCrypto";
import { F, SESSION_KEY } from "../src/lib/sala-kine/ficha";

process.env.SESSION_SECRET ||= "solo-para-pruebas";
const tag = `sala${Date.now().toString(36)}`;
const PIN = { ana: "4826", beto: "7391", jefa: "6153", recep: "9274", coord: "5817" };
type Who = keyof typeof PIN;
const id = {} as Record<Who | "clinic" | "other" | "box" | "patient", string>;

async function user(who: Who, role: "DOCTOR" | "ADMIN" | "SECRETARY", permissions: string[], professionId?: string) {
  const u = await prisma.user.create({
    data: {
      email: `${who}.${tag}@prueba.test`, role, status: "ACTIVE", permissions, clinicalPinHash: await hashPassword(PIN[who]), clinicalPinSetAt: new Date(),
      profile: { create: { firstName: who, lastName: "Prueba" } },
      clinicMemberships: { create: { clinicId: id.clinic, status: "ACTIVE" } },
      ...(role === "DOCTOR" ? { doctorProfile: { create: { isActive: true, professionId, rut: `${who}-${tag}`, rutNormalized: `${who}${tag}` } } } : {}),
    } as never,
  });
  id[who] = u.id;
}

let n = 0;
/** Cita de hoy (creada ayer, salvo que se indique). */
async function appt(doctor: Who, over: Record<string, unknown> = {}) {
  n += 1;
  const startAt = new Date(Date.now() - (Date.now() % 60000));
  const a = await prisma.appointment.create({ data: { clinicId: id.clinic, patientId: id.patient, doctorId: id[doctor], boxId: id.box, startAt, endAt: new Date(startAt.getTime() + 60000 * n), createdAt: new Date(Date.now() - 2 * 86400000), ...over } });
  return a.id;
}
const code = (c: string) => (e: unknown) => e instanceof SalaError && e.code === c;
const status = (s: number) => (e: unknown) => (e as { status?: number }).status === s;
const ask = (appointmentId: string, who: Who = "beto", pin = PIN[who]) => SalaAccess.request({ clinicId: id.clinic, appointmentId, professionalId: id[who], pin });
const decide = (rid: string, who: Who, approve = true, pin = PIN[who]) => SalaAccess.decide({ clinicId: id.clinic, id: rid, approverId: id[who], pin, approve });
const full = { [F.painStart]: "6", [F.techniques]: '["Gimnasio"]', [F.tolerance]: "Buena", [F.painEnd]: "4", [F.next]: "Mantener" };

before(async () => {
  id.clinic = (await prisma.clinic.create({ data: { name: `Sala ${tag}`, city: "Prueba" } })).id;
  id.other = (await prisma.clinic.create({ data: { name: `Otra ${tag}`, city: "Prueba" } })).id;
  const prof = await prisma.profession.create({ data: { name: `Kinesiología ${tag}`, slug: `kine-${tag}` } as never });
  await user("ana", "DOCTOR", ["CLINICAL_VISITS"], prof.id);
  await user("beto", "DOCTOR", ["CLINICAL_VISITS", "AGENDA"], prof.id);
  await user("jefa", "ADMIN", []);
  await user("recep", "SECRETARY", ["AGENDA"]);
  await user("coord", "SECRETARY", ["AGENDA", "REEMPLAZOS"]);
  id.box = (await prisma.box.create({ data: { clinicId: id.clinic, name: "Sala" } as never })).id;
  id.patient = (await prisma.patient.create({ data: { clinicId: id.clinic, firstName: "Paciente", lastName: "Prueba", run: tag, runNormalized: tag } as never })).id;
  await prisma.patientConsent.create({ data: { clinicId: id.clinic, patientId: id.patient, scope: "ATTENTION", textSnapshot: "x", signerName: "Paciente", recordedById: id.ana } as never });
  await prisma.patientBackground.create({ data: { clinicId: id.clinic, patientId: id.patient, updatedById: id.ana, data: encryptField(JSON.stringify({ allergies: "Látex", diseases: "DATO-RESERVADO", medications: "", surgeries: "", contraindications: "Marcapasos" })) } });
});

after(async () => {
  const w = { where: { clinicId: { in: [id.clinic, id.other] } } };
  await prisma.internalAlertRecipient.deleteMany({ where: { alert: { clinicId: id.clinic } } });
  await prisma.internalAlert.deleteMany(w);
  await prisma.salaReplacement.deleteMany(w);
  await prisma.clinicalAccessLog.deleteMany(w);
  await prisma.clinicalAddendum.deleteMany(w);
  await prisma.clinicalRecordVersion.deleteMany(w);
  await prisma.observation.deleteMany(w);
  await prisma.clinicalVisit.deleteMany(w);
  await prisma.appointment.deleteMany(w);
  await prisma.patientConsent.deleteMany(w);
  await prisma.patientBackground.deleteMany(w);
  await prisma.patient.deleteMany(w);
  await prisma.box.deleteMany(w);
  await prisma.auditLog.deleteMany(w);
  await prisma.user.deleteMany({ where: { email: { endsWith: `.${tag}@prueba.test` } } });
  await prisma.clinic.deleteMany({ where: { id: { in: [id.clinic, id.other] } } });
  await prisma.profession.deleteMany({ where: { slug: `kine-${tag}` } });
  await prisma.$disconnect();
});

test("cada profesional abre solo a sus pacientes de hoy y de su sede", async () => {
  assert.equal((await kinesOf(id.clinic)).length, 2);
  const a = await appt("ana");
  assert.equal((await SalaAccess.resolve(id.clinic, a, id.ana)).mode, "full");
  await assert.rejects(SalaAccess.resolve(id.clinic, a, id.beto), code("REPLACEMENT_NEEDED"));
  await assert.rejects(SalaAccess.resolve(id.clinic, a, id.jefa), status(403));
  await assert.rejects(SalaAccess.resolve(id.other, a, id.ana), status(404));
  await assert.rejects(SalaAccess.resolve(id.clinic, await appt("ana", { startAt: new Date(Date.now() + 3 * 86400000), endAt: new Date(Date.now() + 3 * 86400000 + 1800000) }), id.ana), status(404));
  await assert.rejects(SalaAccess.resolve(id.clinic, await appt("ana", { status: "CANCELLED" }), id.ana), status(404));
});

test("nadie se autoriza a sí mismo; el reemplazo vale para una cita y termina al cerrar", async () => {
  const a = await appt("ana");
  const other = await appt("ana");
  await assert.rejects(ask(a, "beto", "0000"), /PIN incorrecto/);
  const r = await ask(a);
  assert.equal(r.status, "PENDING");
  assert.equal((await ask(a)).id, r.id, "no se duplica");
  await assert.rejects(decide(r.id!, "beto"), status(403));
  await assert.rejects(decide(r.id!, "recep"), status(403));
  await assert.rejects(decide(r.id!, "ana", true, PIN.beto), /PIN incorrecto/);
  await assert.rejects(SalaAccess.decide({ clinicId: id.other, id: r.id!, approverId: id.jefa, pin: PIN.jefa, approve: true }), status(404));
  await assert.rejects(SalaAccess.resolve(id.clinic, a, id.beto), code("REPLACEMENT_NEEDED"));
  await decide(r.id!, "ana");
  await assert.rejects(decide(r.id!, "jefa"), status(409));
  const grant = await SalaAccess.resolve(id.clinic, a, id.beto);
  assert.equal(grant.mode, "full");
  await assert.rejects(SalaAccess.resolve(id.clinic, other, id.beto), code("REPLACEMENT_NEEDED"));
  await SalaFicha.start(id.clinic, grant, { typeKey: SESSION_KEY });
  await assert.rejects(SalaFicha.close(id.clinic, grant, { values: { [F.painStart]: "6" } }), /Falta/);
  await SalaFicha.close(id.clinic, grant, { values: full });
  const visit = await prisma.clinicalVisit.findFirstOrThrow({ where: { appointmentId: a } });
  assert.equal(visit.doctorId, id.beto, "el autor es el dueño del PIN");
  await assert.rejects(SalaAccess.resolve(id.clinic, a, id.beto), code("REPLACEMENT_NEEDED"));
  // Quien estaba asignado la ve cerrada: no se edita, se corrige.
  const own = await SalaAccess.resolve(id.clinic, a, id.ana);
  await assert.rejects(SalaFicha.save(id.clinic, own, { values: full }), status(409));
  await assert.rejects(SalaFicha.start(id.clinic, own, { typeKey: SESSION_KEY }), status(409));
  await SalaFicha.correct(id.clinic, own, "Fue rodilla izquierda");
  const view = await SalaFicha.read(id.clinic, own);
  assert.ok(view.state === "closed" && view.corrections.length === 1);
  assert.ok(view.closedAt && Date.now() - new Date(view.closedAt).getTime() < 60_000, "dice a qué hora terminó, no a qué hora empezó");
  // Lo que se anota en la sala queda en sus antecedentes, con la persona del PIN como autora, y no borra lo demás.
  await SalaFicha.note(id.clinic, own, { key: "contraindications", text: "Marcapasos y prótesis de cadera" });
  assert.deepEqual((await SalaFicha.read(id.clinic, own)).alerts, { allergies: "Látex", contraindications: "Marcapasos y prótesis de cadera" });
  assert.equal((await prisma.patientBackground.findFirstOrThrow({ where: { clinicId: id.clinic } })).updatedById, id.ana);
  await SalaFicha.note(id.clinic, own, { key: "contraindications", text: "Marcapasos" });
});

test("quien tiene el permiso o administra autoriza; rechazar no abre nada; si la cita cambia, deja de valer", async () => {
  const a = await appt("ana");
  const r = await ask(a);
  await decide(r.id!, "coord", false);
  await assert.rejects(SalaAccess.resolve(id.clinic, a, id.beto), code("REPLACEMENT_NEEDED"));
  const r2 = await ask(a);
  assert.notEqual(r2.id, r.id);
  await decide(r2.id!, "jefa");
  assert.equal((await SalaAccess.resolve(id.clinic, a, id.beto)).mode, "full");
  const p2 = await prisma.patient.create({ data: { clinicId: id.clinic, firstName: "Otra", lastName: "Persona", run: `${tag}2`, runNormalized: `${tag}2` } as never });
  await prisma.appointment.update({ where: { id: a }, data: { patientId: p2.id } });
  await assert.rejects(SalaAccess.resolve(id.clinic, a, id.beto), code("REPLACEMENT_NEEDED"));
});

test("sin autorización: solo la sesión de hoy, alergias y contraindicaciones; nada del historial", async () => {
  const a = await appt("ana");
  const r = await ask(a);
  await assert.rejects(SalaAccess.proceedLimited({ clinicId: id.clinic, id: r.id!, pin: PIN.ana }), /PIN incorrecto/);
  await SalaAccess.proceedLimited({ clinicId: id.clinic, id: r.id!, pin: PIN.beto });
  const grant = await SalaAccess.resolve(id.clinic, a, id.beto);
  assert.equal(grant.mode, "limited");
  const view = await SalaFicha.read(id.clinic, grant);
  assert.ok(view.state === "new" && view.previous === null);
  assert.deepEqual(view.alerts, { allergies: "Látex", contraindications: "Marcapasos" });
  assert.ok(!JSON.stringify(view).includes("DATO-RESERVADO"));
  assert.deepEqual(view.canNote, { allergies: false, contraindications: false });
  await assert.rejects(SalaFicha.note(id.clinic, grant, { key: "allergies", text: "Ninguna" }), status(403));
  await assert.rejects(SalaFicha.start(id.clinic, grant, { typeKey: "kinesiologia.evaluacion" }), status(403));
  assert.ok(await prisma.internalAlert.count({ where: { clinicId: id.clinic, title: "Atención sin autorización en la sala" } }));
  // Lo que ya empezó la persona asignada no se ve ni se pisa.
  const own = await SalaAccess.resolve(id.clinic, a, id.ana);
  await SalaFicha.start(id.clinic, own, { typeKey: SESSION_KEY });
  await assert.rejects(SalaFicha.read(id.clinic, grant), status(403));
  await assert.rejects(SalaFicha.save(id.clinic, grant, { values: full }), status(403));
});

test("agendarse hoy al paciente de otra persona, o cambiar el profesional desde la Agenda, no abre la ficha", async () => {
  const mine = await appt("beto", { createdAt: new Date(), createdBy: id.recep });
  await assert.rejects(SalaAccess.resolve(id.clinic, mine, id.beto), code("REPLACEMENT_NEEDED"));
  const byBoss = await appt("beto", { createdAt: new Date(), createdBy: id.jefa });
  assert.equal((await SalaAccess.resolve(id.clinic, byBoss, id.beto)).mode, "full");
  const a = await appt("ana");
  const as = (who: Who, role: string, permissions: string[]) => ({ userId: id[who], clinicId: id.clinic, role, permissions });
  await assert.rejects(SalaAccess.assertCanReassign(as("recep", "SECRETARY", ["AGENDA"]), { id: a }, { doctorId: id.beto }), status(403));
  await SalaAccess.assertCanReassign(as("recep", "SECRETARY", ["AGENDA"]), { id: a }, { doctorId: id.ana });
  await SalaAccess.assertCanReassign(as("coord", "SECRETARY", ["AGENDA", "REEMPLAZOS"]), { id: a }, { doctorId: id.beto });
});

test("la llave de la sala es de esta cuenta y esta sede, vence y no se puede alterar", async () => {
  const claims = { s: "cuenta", u: id.ana, c: id.clinic, a: "cita", t: 1 };
  const me = { userId: "cuenta", clinicId: id.clinic };
  const token = await signSala(claims);
  assert.deepEqual(await verifySala(token, me), claims);
  assert.equal(await verifySala(token, { ...me, userId: "otra" }), null);
  assert.equal(await verifySala(token, { ...me, clinicId: id.other }), null);
  assert.equal(await verifySala(await signSala(claims, -1), me), null);
  const forged = Buffer.from(JSON.stringify({ ...claims, u: id.beto, k: "sala", exp: 9999999999 })).toString("base64url");
  assert.equal(await verifySala(`${forged}.${token.split(".")[1]}`, me), null);
});

test("el PIN se bloquea a los 5 errores, también si llegan todos a la vez", async () => {
  await prisma.clinicalAccessLog.deleteMany({ where: { userId: id.recep } });
  const tries = await Promise.allSettled(Array.from({ length: 12 }, () => verifyPinOf(id.recep, id.clinic, "1111")));
  const wrong = tries.filter((t) => t.status === "rejected" && /PIN incorrecto/.test(String(t.reason))).length;
  assert.ok(wrong <= 5, `se probaron ${wrong}`);
  await assert.rejects(verifyPinOf(id.recep, id.clinic, PIN.recep), status(423));
});
