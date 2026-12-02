// Encuesta de satisfacción: reglas puras y flujo contra la base (enlace, respuesta única, tarea por nota baja).
// Corre contra la base de pruebas con los datos de `npm run seed:test` (no necesita el servidor). Limpia lo que crea.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { cleanComment, computeStats, isValidScore, surveyState, SURVEY_COMMENT_MAX } from "../src/lib/surveys";
import { SurveyError, SurveyService } from "../src/server/surveys/SurveyService";
import { syncTaskRules } from "../src/server/tareas/rules";

const CENTRO = "seed_cm_clinic_centro";
const DOCTOR = "seed_cm_usr_doc_general";
const PACIENTE = "seed_cm_pat_ctro_18";
const BOX = "seed_cm_box_ctro_1";

const created: string[] = [];
after(async () => {
  await prisma.task.deleteMany({ where: { appointmentId: { in: created } } });
  await prisma.appointment.deleteMany({ where: { id: { in: created } } }); // las encuestas se borran en cascada
});

/** Cita en una fecha antigua (no choca con la agenda real de los datos de prueba). */
async function appointment(status: "COMPLETED" | "SCHEDULED", minute: number) {
  const startAt = new Date(Date.UTC(2020, 0, 6, 12, minute));
  const a = await prisma.appointment.create({
    data: { clinicId: CENTRO, patientId: PACIENTE, doctorId: DOCTOR, boxId: BOX, startAt, endAt: new Date(startAt.getTime() + 20 * 60000), status },
    select: { id: true },
  });
  created.push(a.id);
  return a.id;
}

test("reglas puras: nota válida, comentario limpio y estado de la encuesta", () => {
  assert.ok(isValidScore(1) && isValidScore(5));
  assert.ok(!isValidScore(0) && !isValidScore(6) && !isValidScore(3.5) && !isValidScore("4"));
  assert.equal(cleanComment("   "), null);
  assert.equal(cleanComment("  muy   buena\n atención "), "muy buena atención");
  assert.equal(cleanComment("x".repeat(SURVEY_COMMENT_MAX + 50))?.length, SURVEY_COMMENT_MAX);
  const now = new Date("2026-11-29T12:00:00Z");
  assert.equal(surveyState({ respondedAt: null, expiresAt: new Date("2026-11-30T00:00:00Z") }, now), "open");
  assert.equal(surveyState({ respondedAt: null, expiresAt: new Date("2026-11-29T11:00:00Z") }, now), "expired");
  assert.equal(surveyState({ respondedAt: now, expiresAt: new Date("2026-11-01T00:00:00Z") }, now), "responded");
});

test("cifras: promedio, distribución, satisfechos y tasa de respuesta", () => {
  const at = new Date();
  const s = computeStats([
    { score: 5, respondedAt: at },
    { score: 4, respondedAt: at },
    { score: 2, respondedAt: at },
    { score: null, respondedAt: null },
  ]);
  assert.deepEqual(s.distribution, [0, 1, 0, 1, 1]);
  assert.equal(s.sent, 4);
  assert.equal(s.responded, 3);
  assert.equal(s.responseRate, 75);
  assert.equal(s.average, 3.7);
  assert.equal(s.satisfiedRate, 67);
  const empty = computeStats([]);
  assert.equal(empty.average, null);
  assert.equal(empty.responseRate, 0);
});

test("el enlace solo se crea para citas atendidas de la sede", async () => {
  const pending = await appointment("SCHEDULED", 0);
  await assert.rejects(
    () => SurveyService.createLink({ clinicId: CENTRO, appointmentId: pending, userId: DOCTOR }),
    (e: unknown) => e instanceof SurveyError && e.code === "not_attended",
  );
  const done = await appointment("COMPLETED", 20);
  await assert.rejects(
    () => SurveyService.createLink({ clinicId: "otra_sede_que_no_existe", appointmentId: done, userId: DOCTOR }),
    (e: unknown) => e instanceof SurveyError && e.code === "not_found",
  );
});

test("responder: el enlace nuevo reemplaza al anterior, se guarda una sola vez y no expone datos clínicos", async () => {
  const id = await appointment("COMPLETED", 40);
  const first = await SurveyService.createLink({ clinicId: CENTRO, appointmentId: id, userId: DOCTOR });
  const second = await SurveyService.createLink({ clinicId: CENTRO, appointmentId: id, userId: DOCTOR });
  await assert.rejects(() => SurveyService.getPublic(first.token), (e: unknown) => e instanceof SurveyError && e.code === "not_found");

  const view = await SurveyService.getPublic(second.token);
  assert.equal(view.state, "open");
  assert.deepEqual(Object.keys(view).sort(), ["clinic", "dateLabel", "doctorName", "patientFirstName", "score", "state"]);
  const stored = await prisma.satisfactionSurvey.findUnique({ where: { appointmentId: id }, select: { tokenHash: true } });
  assert.notEqual(stored?.tokenHash, second.token, "solo se guarda el hash del token");

  await assert.rejects(() => SurveyService.respond(second.token, { score: 9 }), (e: unknown) => e instanceof SurveyError && e.code === "invalid");
  await SurveyService.respond(second.token, { score: 5, comment: "  Muy amables  " });
  await assert.rejects(
    () => SurveyService.respond(second.token, { score: 1 }),
    (e: unknown) => e instanceof SurveyError && e.code === "already_answered",
  );
  const saved = await prisma.satisfactionSurvey.findUnique({ where: { appointmentId: id } });
  assert.equal(saved?.score, 5);
  assert.equal(saved?.comment, "Muy amables");
  assert.equal((await SurveyService.getPublic(second.token)).state, "responded");
  await assert.rejects(
    () => SurveyService.createLink({ clinicId: CENTRO, appointmentId: id, userId: DOCTOR }),
    (e: unknown) => e instanceof SurveyError && e.code === "already_answered",
  );
});

test("una encuesta vencida no se puede responder", async () => {
  const id = await appointment("COMPLETED", 60);
  const { token } = await SurveyService.createLink({ clinicId: CENTRO, appointmentId: id, userId: DOCTOR });
  await prisma.satisfactionSurvey.update({ where: { appointmentId: id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await SurveyService.getPublic(token)).state, "expired");
  await assert.rejects(() => SurveyService.respond(token, { score: 4 }), (e: unknown) => e instanceof SurveyError && e.code === "expired");
});

test("nota baja: crea «Llamar a paciente insatisfecho» para el Administrador, sin duplicar", async () => {
  const id = await appointment("COMPLETED", 80);
  const { token } = await SurveyService.createLink({ clinicId: CENTRO, appointmentId: id, userId: DOCTOR });
  await SurveyService.respond(token, { score: 1, comment: "Esperé mucho" });
  await syncTaskRules(CENTRO, { force: true, only: ["ENCUESTA_BAJA"] });
  await syncTaskRules(CENTRO, { force: true, only: ["ENCUESTA_BAJA"] });
  const tasks = await prisma.task.findMany({ where: { clinicId: CENTRO, ruleKey: "ENCUESTA_BAJA", appointmentId: id } });
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].status, "OPEN");
  assert.equal(tasks[0].assignedRole, "ADMIN");
  assert.equal(tasks[0].requiredPermission, "ADMIN");
  assert.match(tasks[0].title, /^Llamar a paciente insatisfecho · \S+ \S\.$/);
  assert.ok(!tasks[0].title.includes("Esperé"), "el comentario no va en el título");
});

test("resumen: los comentarios solo salen cuando se piden (Administrador)", async () => {
  const withComments = await SurveyService.summary(CENTRO, { days: 365, now: new Date(Date.now() + 1000), withComments: true });
  const without = await SurveyService.summary(CENTRO, { days: 365, now: new Date(Date.now() + 1000) });
  assert.equal(without.comments, null);
  assert.ok(withComments.comments && withComments.comments.some((c) => c.comment === "Esperé mucho"));
  assert.ok(withComments.stats.responded >= 2);
});
