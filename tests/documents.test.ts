// PA07: documentos personalizables. Unitarias del catálogo de datos, la lectura del texto, el reemplazo (sin HTML) y el
// PDF; contra la base (MediGest Centro): versiones de la plantilla, emitir el documento (PDF privado que descuenta
// espacio), quién ve los clínicos, portal y correo en modo de prueba. Borra lo creado al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
process.env.IMAGING_STORAGE = "local";
process.env.MAIL_DRY_RUN = "1";
import { prisma } from "../src/lib/prisma";
import { fillBlocks, parseTemplateHtml, pdfSafe, templateVariables, unknownVariables } from "../src/lib/documents/documentTemplate";
import { renderDocumentPdf } from "../src/server/documents/documentPdf";
import { DocumentError, PatientDocumentsService } from "../src/server/documents/PatientDocumentsService";
import { FormTemplatesService } from "../src/server/form-templates/FormTemplatesService";
import { closeBusForTests } from "../src/server/realtime/bus";

const CENTRO = "seed_cm_clinic_centro";
const ADMIN = "seed_env_admin_sede";
const DOCTOR = "seed_cm_usr_doc_general";
const BASE_URL = process.env.BASE_URL ?? "http://localhost:3100";
let dbOk = false;
let patientId: string | null = null;
const templateIds: string[] = [];

const pageCount = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;

before(async () => {
  dbOk = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
  if (!dbOk) return;
  const r = Math.floor(Math.random() * 1e8);
  const p = await prisma.patient.create({ data: { clinicId: CENTRO, firstName: "Documento", lastName: `Prueba ${r}`, run: `${r}-K`, runNormalized: `${r}KD${Date.now()}`, birthDate: new Date("1990-05-20T00:00:00Z") } });
  patientId = p.id;
});

after(async () => {
  if (dbOk) {
    if (patientId) {
      const docs = await prisma.patientDocument.findMany({ where: { patientId }, select: { storageKey: true } });
      await prisma.storedFile.deleteMany({ where: { clinicId: CENTRO, storageKey: { in: docs.map((d) => d.storageKey) } } });
      await prisma.patientDocument.deleteMany({ where: { patientId } });
      await prisma.patient.delete({ where: { id: patientId } }).catch(() => undefined);
    }
    if (templateIds.length) await prisma.formTemplate.deleteMany({ where: { id: { in: templateIds } } });
  }
  await closeBusForTests();
  await prisma.$disconnect();
});

test("catálogo: detecta los datos usados y los desconocidos", () => {
  const html = '<p>Hola <span data-variable="paciente.nombre">{{paciente.nombre}}</span>, {{ fecha }} y {{paciente.apodo}}</p>';
  assert.deepEqual(templateVariables(html), ["paciente.nombre", "fecha", "paciente.apodo"]);
  assert.deepEqual(unknownVariables(html), ["paciente.apodo"]);
});

test("lectura del texto: títulos, negrita, listas numeradas, saltos de página y entidades", () => {
  const blocks = parseTemplateHtml(
    '<h2>Orden</h2><p style="text-align: center">Para <strong>{{paciente.nombre}}</strong> &amp; familia</p><ol><li><p>Hemograma</p></li><li><p>Perfil lipídico</p></li></ol><hr><p>Segunda página</p><p></p>',
  );
  assert.equal(blocks.length, 6, "el párrafo vacío del final se quita");
  assert.equal(blocks[0].kind, "h2");
  const p = blocks[1];
  assert.ok(p.kind === "p" && p.align === "center");
  assert.deepEqual(p.kind === "p" ? p.runs : [], [
    { text: "Para ", bold: false, italic: false },
    { text: "", bold: true, italic: false, variable: "paciente.nombre" },
    { text: " & familia", bold: false, italic: false },
  ]);
  assert.deepEqual(
    blocks.filter((b) => b.kind === "li").map((b) => (b.kind === "li" ? b.marker : "")),
    ["1.", "2."],
  );
  assert.equal(blocks[4].kind, "pagebreak");
});

test("reemplazo: los datos entran como texto (sin HTML) y lo que falta queda marcado", () => {
  const blocks = parseTemplateHtml("<p>{{paciente.nombre}} · {{paciente.rut}}</p>");
  const { blocks: filled, missing } = fillBlocks(blocks, { "paciente.nombre": "<script>alert(1)</script> Ñandú" });
  const text = filled[0].kind === "p" ? filled[0].runs.map((r) => r.text).join("") : "";
  assert.equal(text, "<script>alert(1)</script> Ñandú · [falta: RUT del paciente]");
  assert.deepEqual(missing, ["paciente.rut"]);
  assert.equal(parseTemplateHtml("<p>&lt;b&gt;no es negrita&lt;/b&gt;</p>")[0].kind, "p");
});

test("PDF: membrete sin logo, tildes y ñ, salto de página y textos largos en varias páginas", () => {
  assert.equal(pdfSafe("“Hola” — ñandú… €5 😀"), '"Hola" - ñandú... EUR5 ');
  const letterhead = { name: "Centro Médico Ñuñoa", address: "Av. Irarrázaval 1234", phone: "+56 2 2345 6789" };
  const short = renderDocumentPdf({ letterhead, title: "Orden de examen", blocks: parseTemplateHtml("<p>Uno</p><hr><p>Dos</p>"), signer: { name: "Dra. Prueba" } });
  assert.equal(short.subarray(0, 5).toString(), "%PDF-");
  assert.equal(pageCount(short), 2);
  const long = renderDocumentPdf({ letterhead, title: "Informe", blocks: parseTemplateHtml(`<p>${"palabra ".repeat(3000)}</p>`), draft: true });
  assert.ok(pageCount(long) >= 3, `páginas: ${pageCount(long)}`);
  // Una palabra más larga que la línea no rompe el PDF.
  assert.ok(renderDocumentPdf({ letterhead, title: "X", blocks: parseTemplateHtml(`<p>${"a".repeat(800)}</p>`) }).length > 0);
});

test("plantilla: datos desconocidos no se guardan; cada guardado crea una versión", async (t) => {
  if (!dbOk) return t.skip("base no disponible");
  const admin = { userId: ADMIN, role: "ADMIN" };
  await assert.rejects(FormTemplatesService.create(CENTRO, admin, { name: `Doc malo ${Date.now()}`, templateType: "GENERIC", body: "<p>{{paciente.apodo}}</p>", fields: [] }), /Datos desconocidos/);
  const created = await FormTemplatesService.create(CENTRO, admin, { name: `Receta prueba ${Date.now()}`, templateType: "PRESCRIPTION", body: "<p>{{paciente.nombre}}</p>", fields: [] });
  templateIds.push(created.id);
  assert.equal(created.version, 1);
  const updated = await FormTemplatesService.update(created.id, CENTRO, admin, { body: "<p>Paciente: {{paciente.nombre}} · {{paciente.edad}}</p><p>Paracetamol 500 mg</p>" });
  assert.equal(updated.version, 2);
  const same = await FormTemplatesService.update(created.id, CENTRO, admin, { includeLogo: false });
  assert.equal(same.version, 2, "quitar el logo no cambia el contenido");
  const versions = await prisma.formTemplateVersion.findMany({ where: { templateId: created.id }, orderBy: { version: "asc" } });
  assert.deepEqual(versions.map((v) => v.version), [1, 2]);
  assert.equal(versions[0].body, "<p>{{paciente.nombre}}</p>", "la versión 1 se conserva tal cual");
});

test("emitir: PDF privado con la versión de la plantilla, descuenta espacio; los clínicos solo para el equipo clínico", async (t) => {
  if (!dbOk || !patientId || !templateIds[0]) return t.skip("base no disponible");
  const doctor = { userId: DOCTOR, role: "DOCTOR", clinical: true };
  const reception = { userId: ADMIN, role: "SECRETARY", clinical: false };
  const doc = await PatientDocumentsService.create({ clinicId: CENTRO, patientId, templateId: templateIds[0], actor: doctor });
  const row = await prisma.patientDocument.findUniqueOrThrow({ where: { id: doc.id } });
  assert.equal(row.templateVersion, 2);
  assert.equal(row.clinical, true);
  assert.equal(row.status, "ISSUED");
  const stored = await prisma.storedFile.findFirst({ where: { ownerType: "PatientDocument", ownerId: doc.id } });
  assert.equal(stored?.category, "DOCUMENT");
  assert.equal(stored?.status, "COMMITTED");
  const { buffer } = await PatientDocumentsService.file(CENTRO, patientId, doc.id, doctor);
  assert.equal(buffer.subarray(0, 5).toString(), "%PDF-");
  assert.deepEqual((await PatientDocumentsService.list(CENTRO, patientId, doctor)).map((d) => d.id), [doc.id]);
  // Recepción no ve ni emite documentos clínicos.
  assert.deepEqual(await PatientDocumentsService.list(CENTRO, patientId, reception), []);
  await assert.rejects(PatientDocumentsService.file(CENTRO, patientId, doc.id, reception), (e) => e instanceof DocumentError && e.status === 403);
  await assert.rejects(PatientDocumentsService.create({ clinicId: CENTRO, patientId, templateId: templateIds[0], actor: reception }), (e) => e instanceof DocumentError && e.status === 403);
  // Otra sede no lo encuentra.
  await assert.rejects(PatientDocumentsService.file("seed_cm_clinic_norte", patientId, doc.id, doctor), (e) => e instanceof DocumentError && e.status === 404);
});

test("compartir: portal y correo (modo de prueba); sin correo del paciente responde 409", async (t) => {
  if (!dbOk || !patientId) return t.skip("base no disponible");
  const doctor = { userId: DOCTOR, role: "DOCTOR", clinical: true };
  const [doc] = await PatientDocumentsService.list(CENTRO, patientId, doctor);
  await assert.rejects(PatientDocumentsService.share({ clinicId: CENTRO, patientId, id: doc.id, via: "email", actor: doctor }), (e) => e instanceof DocumentError && e.status === 409);
  await PatientDocumentsService.share({ clinicId: CENTRO, patientId, id: doc.id, via: "portal", actor: doctor });
  assert.deepEqual((await PatientDocumentsService.portalList(CENTRO, patientId)).map((d) => d.id), [doc.id]);
  await prisma.patient.update({ where: { id: patientId }, data: { email: "documento.prueba@medigest.test" } });
  const res = await PatientDocumentsService.share({ clinicId: CENTRO, patientId, id: doc.id, via: "email", actor: doctor });
  assert.deepEqual(res.sentVia.sort(), ["email", "portal"]);
  const row = await prisma.patientDocument.findUniqueOrThrow({ where: { id: doc.id } });
  assert.equal(row.status, "SENT");
  await PatientDocumentsService.unpublish({ clinicId: CENTRO, patientId, id: doc.id, actor: doctor });
  assert.deepEqual(await PatientDocumentsService.portalList(CENTRO, patientId), []);
});

test("HTTP: documentos y vista previa requieren sesión", async (t) => {
  const res = await fetch(`${BASE_URL}/api/patients/x/documents`, { redirect: "manual" }).catch(() => null);
  if (!res) return t.skip("servidor no disponible");
  assert.ok([401, 403].includes(res.status), `lista ${res.status}`);
  for (const [url, method] of [["/api/patients/x/documents/preview", "POST"], ["/api/patients/x/documents/y/file", "GET"], ["/api/patients/x/documents/y/share", "POST"], ["/api/form-templates/x/versions", "GET"]] as const) {
    const r = await fetch(`${BASE_URL}${url}`, { method, redirect: "manual" });
    assert.ok([401, 403].includes(r.status), `${url} ${r.status}`);
  }
});
