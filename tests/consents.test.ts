// PA04: consentimientos por procedimiento. Unitarias de la verificación de identidad, la firma y la copia de texto;
// contra la base (MediGest Centro, paciente y cita de prueba a las 21:00): requisito por tipo de atención, enlace,
// verificación con bloqueo, firma (copia fija aunque la plantilla cambie, firma cifrada, PDF archivado), reuso 410,
// vencido 410, tableta anulada y revocación con motivo. Borra todo al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
process.env.IMAGING_STORAGE = "local";
import { prisma } from "../src/lib/prisma";
import { addDaysToDateString, chileDateString, chileLocalToDate, weekdayOf } from "../src/lib/chileTime";
import { blocksToText, consentAnswerMatches, isSignatureDataUrl, parseDayInput } from "../src/lib/consents/consentSigning";
import { parseTemplateHtml } from "../src/lib/documents/documentTemplate";
import { HolidayService } from "../src/server/holidays/HolidayService";
import { AppointmentsService } from "../src/server/appointments/AppointmentsService";
import { ConsentError, ConsentRequestService, MAX_VERIFY_ATTEMPTS } from "../src/server/consents/ConsentRequestService";
import { FormTemplatesService } from "../src/server/form-templates/FormTemplatesService";
import { closeBusForTests } from "../src/server/realtime/bus";

const CENTRO = "seed_cm_clinic_centro";
const ADMIN = "seed_env_admin_sede";
const DOCTOR = "seed_cm_usr_doc_general";
const BOX = "seed_cm_box_ctro_1";
const BASE_URL = process.env.BASE_URL ?? "http://localhost:3100";
const TYPE_KEY = `custom:prueba-consent-${Date.now()}`;
const admin = { userId: ADMIN, role: "ADMIN" };
// PNG mínimo válido (cabecera real) con relleno: basta para la validación de formato.
const PNG = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 7)]).toString("base64")}`;

let dbOk = false;
let patientId: string | null = null;
let appointmentId: string | null = null;
let templateId: string | null = null;

const rejectsWith = (status: number) => (e: unknown) => e instanceof ConsentError && e.status === status;

before(async () => {
  dbOk = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
  if (!dbOk) return;
  const r = Math.floor(Math.random() * 1e8);
  const p = await prisma.patient.create({
    data: { clinicId: CENTRO, firstName: "Consentimiento", lastName: `Prueba ${r}`, run: `${r}-K`, runNormalized: `${r}KC${Date.now()}`, birthDate: new Date("1985-03-14T00:00:00Z") },
  });
  patientId = p.id;
  let day = addDaysToDateString(chileDateString(new Date()), 12);
  while (weekdayOf(day) === 0 || (await HolidayService.closedDays(CENTRO, day, day)).has(day)) day = addDaysToDateString(day, 1);
  const startAt = chileLocalToDate(day, "21:00");
  const a = await AppointmentsService.create({ clinicId: CENTRO, patientId: p.id, doctorId: DOCTOR, boxId: BOX, startAt, endAt: new Date(startAt.getTime() + 30 * 60_000) });
  appointmentId = a.id;
  await prisma.appointment.update({ where: { id: a.id }, data: { attentionTypeKey: TYPE_KEY } });
});

after(async () => {
  if (dbOk) {
    if (patientId) {
      const docs = await prisma.patientDocument.findMany({ where: { patientId }, select: { storageKey: true } });
      await prisma.storedFile.deleteMany({ where: { clinicId: CENTRO, storageKey: { in: docs.map((d) => d.storageKey) } } });
      await prisma.patientDocument.deleteMany({ where: { patientId } });
      await prisma.consentRequest.deleteMany({ where: { patientId } });
      await prisma.patientConsent.deleteMany({ where: { patientId } });
      if (appointmentId) await prisma.appointment.deleteMany({ where: { id: appointmentId } });
      await prisma.patient.delete({ where: { id: patientId } }).catch(() => undefined);
    }
    if (templateId) {
      await prisma.treatmentConsentTemplate.deleteMany({ where: { templateId } });
      await prisma.formTemplate.deleteMany({ where: { id: templateId } });
    }
  }
  await closeBusForTests();
  await prisma.$disconnect();
});

test("identidad: fecha de nacimiento en dos formatos; sin fecha, el RUT completo", () => {
  const birth = new Date("1985-03-14T00:00:00Z");
  assert.equal(parseDayInput("14/03/1985"), "1985-03-14");
  assert.ok(consentAnswerMatches("1985-03-14", { birthDate: birth, run: "12345678-5" }));
  assert.ok(consentAnswerMatches("14-3-1985", { birthDate: birth, run: null }));
  assert.ok(!consentAnswerMatches("1985-03-15", { birthDate: birth, run: null }));
  assert.ok(!consentAnswerMatches("12.345.678-5", { birthDate: birth, run: "12345678-5" }), "si hay fecha, se pide la fecha");
  assert.ok(consentAnswerMatches("12.345.678-5", { birthDate: null, run: "12345678-5" }));
  assert.ok(!consentAnswerMatches("12.345.678", { birthDate: null, run: "12345678-5" }));
});

test("firma y copia: solo PNG de tamaño razonable; la copia firmada es texto plano", () => {
  assert.ok(isSignatureDataUrl(PNG));
  assert.ok(!isSignatureDataUrl("data:image/png;base64,AAAA"));
  assert.ok(!isSignatureDataUrl(PNG.replace("image/png", "image/svg+xml")));
  assert.ok(!isSignatureDataUrl(`data:image/png;base64,${Buffer.alloc(400, 1).toString("base64")}`), "sin cabecera PNG");
  const text = blocksToText("Consentimiento", parseTemplateHtml("<p>Yo, <strong>Ana</strong>, acepto.</p><ul><li><p>Riesgo uno</p></li></ul>"));
  assert.equal(text, "Consentimiento\n\nYo, Ana, acepto.\n- Riesgo uno");
});

test("requisito: la cita con ese tipo de atención pide el consentimiento y la atención no se inicia sin él", async (t) => {
  if (!dbOk || !appointmentId) return t.skip("base no disponible");
  const tpl = await FormTemplatesService.create(CENTRO, admin, {
    name: `Consentimiento prueba ${Date.now()}`,
    templateType: "CONSENT",
    body: "<p>Yo, {{paciente.nombre}}, acepto el procedimiento de prueba.</p>",
    fields: [],
  });
  templateId = tpl.id;
  await ConsentRequestService.setRequirements(CENTRO, tpl.id, { treatmentIds: [], attentionTypeKeys: [TYPE_KEY] }, admin);
  const state = await ConsentRequestService.forAppointment(CENTRO, appointmentId);
  assert.deepEqual(state.items.map((i) => i.status), ["missing"]);
  assert.deepEqual(await ConsentRequestService.missingForStart(CENTRO, appointmentId, TYPE_KEY), [tpl.name]);
  assert.deepEqual(await ConsentRequestService.missingForStart(CENTRO, appointmentId, "otro-tipo"), [], "otro tipo de atención no lo pide");
});

test("enlace: verificación con errores contados; firma con la copia fija; reusar da 410", async (t) => {
  if (!dbOk || !appointmentId || !patientId || !templateId) return t.skip("base no disponible");
  const req = await ConsentRequestService.create({ clinicId: CENTRO, patientId, appointmentId, templateId, channel: "LINK", actor: admin });
  assert.ok(req.url.endsWith(`/firmar/${req.token}`));
  const row = await prisma.consentRequest.findUniqueOrThrow({ where: { id: req.id } });
  assert.notEqual(row.tokenHash, req.token, "se guarda solo el hash");
  const info = await ConsentRequestService.publicInfo(req.token);
  assert.equal(info.verifyWith, "birthDate");
  assert.ok(!JSON.stringify(info).includes("Consentimiento Prueba"), "antes de verificar no muestra datos del paciente");
  await assert.rejects(ConsentRequestService.verify(req.token, "2000-01-01"), rejectsWith(403));
  const view = await ConsentRequestService.verify(req.token, "14/03/1985");
  assert.ok(JSON.stringify(view.blocks).includes("Consentimiento Prueba"), "la copia trae el nombre del paciente");
  // La plantilla cambia después del envío: vale la copia guardada.
  await FormTemplatesService.update(templateId, CENTRO, admin, { body: "<p>Texto nuevo distinto.</p>" });
  const signed = await ConsentRequestService.sign(req.token, { answer: "1985-03-14", signerName: "Ana Representante", relation: "PARENT", signature: PNG, accept: true, ip: "203.0.113.9", userAgent: "prueba" });
  const consent = await prisma.patientConsent.findUniqueOrThrow({ where: { id: signed.consentId } });
  assert.equal(consent.scope, "PROCEDURE");
  assert.equal(consent.templateVersion, 1);
  assert.equal(consent.signerRelation, "PARENT");
  assert.equal(consent.ip, "203.0.113.9");
  assert.ok(consent.textSnapshot.includes("acepto el procedimiento de prueba"));
  assert.ok(!consent.textSnapshot.includes("Texto nuevo"));
  assert.ok(consent.signature && !consent.signature.includes("data:image"), "la firma va cifrada");
  assert.ok(signed.documentId, "el PDF quedó archivado");
  const doc = await prisma.patientDocument.findUniqueOrThrow({ where: { id: signed.documentId! } });
  assert.equal(doc.status, "SIGNED");
  assert.equal(doc.templateType, "CONSENT");
  assert.equal((await ConsentRequestService.forAppointment(CENTRO, appointmentId)).items[0].status, "signed");
  assert.deepEqual(await ConsentRequestService.missingForStart(CENTRO, appointmentId, TYPE_KEY), []);
  await assert.rejects(ConsentRequestService.publicInfo(req.token), rejectsWith(410));
  await assert.rejects(ConsentRequestService.sign(req.token, { answer: "1985-03-14", signerName: "Otra", relation: "SELF", signature: PNG, accept: true }), rejectsWith(410));
});

test("bloqueo tras 5 errores, enlace vencido y tableta anulada", async (t) => {
  if (!dbOk || !appointmentId || !patientId || !templateId) return t.skip("base no disponible");
  const a = await ConsentRequestService.create({ clinicId: CENTRO, patientId, appointmentId, templateId, channel: "LINK", actor: admin });
  for (let i = 1; i < MAX_VERIFY_ATTEMPTS; i++) await assert.rejects(ConsentRequestService.verify(a.token, "1999-12-31"), rejectsWith(403));
  await assert.rejects(ConsentRequestService.verify(a.token, "1999-12-31"), rejectsWith(423));
  await assert.rejects(ConsentRequestService.verify(a.token, "1985-03-14"), rejectsWith(423), "bloqueado aunque ahora acierte");

  const b = await ConsentRequestService.create({ clinicId: CENTRO, patientId, appointmentId, templateId, channel: "LINK", actor: admin });
  await prisma.consentRequest.update({ where: { id: b.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  await assert.rejects(ConsentRequestService.publicInfo(b.token), rejectsWith(410));

  const k = await ConsentRequestService.create({ clinicId: CENTRO, patientId, appointmentId, templateId, channel: "KIOSK", actor: admin });
  const kRow = await prisma.consentRequest.findUniqueOrThrow({ where: { id: k.id } });
  assert.ok(kRow.expiresAt.getTime() - Date.now() <= 2 * 3600_000 + 5000, "la tableta vence en 2 horas");
  await ConsentRequestService.cancel(CENTRO, k.id, admin);
  await assert.rejects(ConsentRequestService.publicInfo(k.token), rejectsWith(410));
  await assert.rejects(ConsentRequestService.cancel("seed_cm_clinic_norte", k.id, admin), rejectsWith(404));
});

test("revocar pide motivo y vuelve a pedir la firma", async (t) => {
  if (!dbOk || !appointmentId || !patientId || !templateId) return t.skip("base no disponible");
  const consent = await prisma.patientConsent.findFirstOrThrow({ where: { patientId, templateId, revokedAt: null } });
  await assert.rejects(ConsentRequestService.revoke({ clinicId: CENTRO, patientId, consentId: consent.id, reason: "no", actor: admin }), rejectsWith(400));
  await ConsentRequestService.revoke({ clinicId: CENTRO, patientId, consentId: consent.id, reason: "El paciente cambió de opinión", actor: admin });
  const row = await prisma.patientConsent.findUniqueOrThrow({ where: { id: consent.id } });
  assert.ok(row.revokedAt);
  assert.equal(row.revokeReason, "El paciente cambió de opinión");
  assert.equal((await ConsentRequestService.forAppointment(CENTRO, appointmentId)).items[0].status, "missing");
  await assert.rejects(ConsentRequestService.revoke({ clinicId: CENTRO, patientId, consentId: consent.id, reason: "otra vez más", actor: admin }), rejectsWith(409));
});

test("HTTP: las rutas del equipo piden sesión; un token inválido no abre nada", async (t) => {
  const res = await fetch(`${BASE_URL}/api/public/consents/no-existe-este-token-de-prueba-123`, { redirect: "manual" }).catch(() => null);
  if (!res) return t.skip("servidor no disponible");
  assert.equal(res.status, 404);
  const sign = await fetch(`${BASE_URL}/api/public/consents/no-existe-este-token-de-prueba-123/sign`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert.equal(sign.status, 400);
  for (const [url, method] of [["/api/consent-requests", "POST"], ["/api/consent-requests/x/cancel", "POST"], ["/api/appointments/x/consents", "GET"], ["/api/form-templates/x/consent-requirements", "GET"], ["/api/patients/x/consents/y/revoke", "POST"]] as const) {
    const r = await fetch(`${BASE_URL}${url}`, { method, redirect: "manual" });
    assert.ok([401, 403].includes(r.status), `${url} ${r.status}`);
  }
});
