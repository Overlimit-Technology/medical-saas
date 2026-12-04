// PA14 (resto): fotos sin metadatos, DICOM derivado, tipos y consentimiento de fotos. Las unitarias no tocan la
// base; las de integración usan un paciente de prueba propio en MediGest Centro (se borra al final) y se saltan si
// la base no responde.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { hasExif, stripImageMetadata } from "../src/server/imaging/stripMetadata";
import { isDicom, validateImagingFile } from "../src/server/imaging/fileSignature";
import { comparableZones } from "../src/presentation/pacientes/imaging/zones";
import { hasPhotoConsent, recordPhotoConsent } from "../src/server/consents/PhotoConsent";

const CENTRO = "seed_cm_clinic_centro";
const ACTOR = "seed_env_admin_sede";
const BASE_URL = process.env.BASE_URL ?? "http://localhost:3100";
let dbOk = false;
let patientId: string | null = null;

function segment(marker: number, payload: Buffer) {
  const head = Buffer.alloc(4);
  head[0] = 0xff;
  head[1] = marker;
  head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([head, payload]);
}

/** JPEG mínimo con APP0 (JFIF), APP1 (EXIF con «GPS»), COM, una tabla y SOS + datos + EOI. */
function fakeJpeg() {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, Buffer.from("JFIF\0\x01\x02\0\0\x01\0\x01\0\0", "latin1")),
    segment(0xe1, Buffer.from("Exif\0\0GPS-LAT-33.45-LON-70.66", "latin1")),
    segment(0xfe, Buffer.from("comentario con nombre", "latin1")),
    segment(0xdb, Buffer.alloc(65, 1)),
    Buffer.from([0xff, 0xda, 0x00, 0x08, 1, 2, 3, 4, 5, 6]),
    Buffer.from([0x11, 0x22, 0x33, 0xff, 0x00, 0x44]),
    Buffer.from([0xff, 0xd9]),
  ]);
}

function pngChunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  return Buffer.concat([len, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
}

function riffChunk(type: string, data: Buffer) {
  const head = Buffer.alloc(8);
  head.write(type, 0, "latin1");
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
}

before(async () => {
  dbOk = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
  if (!dbOk) return;
  const r = Math.floor(Math.random() * 1e8);
  const p = await prisma.patient.create({ data: { clinicId: CENTRO, firstName: "Foto", lastName: `Prueba ${r}`, run: `${r}-K`, runNormalized: `${r}KF${Date.now()}` } });
  patientId = p.id;
});

after(async () => {
  if (patientId) {
    await prisma.patientConsent.deleteMany({ where: { patientId } });
    await prisma.patient.delete({ where: { id: patientId } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

test("JPEG: quita EXIF (con la ubicación) y el comentario; conserva la imagen", () => {
  const jpg = fakeJpeg();
  assert.ok(hasExif(jpg));
  const { buffer, removed } = stripImageMetadata(jpg, "image/jpeg");
  assert.ok(removed);
  assert.ok(!hasExif(buffer));
  assert.ok(!buffer.includes(Buffer.from("GPS", "latin1")));
  assert.ok(!buffer.includes(Buffer.from("comentario", "latin1")));
  assert.ok(buffer.includes(Buffer.from("JFIF", "latin1")), "conserva APP0");
  // Los datos después de SOS quedan idénticos, incluido el 0xFF00 escapado.
  assert.ok(buffer.subarray(buffer.length - 18).equals(jpg.subarray(jpg.length - 18)));
  assert.equal(validateImagingFile(buffer).ok, true);
  // Sin EXIF: no cambia nada.
  const again = stripImageMetadata(buffer, "image/jpeg");
  assert.equal(again.removed, false);
});

test("PNG y WebP: quita eXIf/tEXt y EXIF/XMP (y apaga sus marcas en VP8X)", () => {
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", Buffer.alloc(13)),
    pngChunk("eXIf", Buffer.from("GPS", "latin1")),
    pngChunk("tEXt", Buffer.from("Author\0Ana", "latin1")),
    pngChunk("IDAT", Buffer.alloc(10, 7)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  const p = stripImageMetadata(png, "image/png");
  assert.ok(p.removed);
  assert.ok(!p.buffer.includes(Buffer.from("eXIf", "latin1")));
  assert.ok(!p.buffer.includes(Buffer.from("Author", "latin1")));
  assert.ok(p.buffer.includes(Buffer.from("IDAT", "latin1")));

  const vp8x = Buffer.alloc(10);
  vp8x[0] = 0x08 | 0x04 | 0x10;
  const body = Buffer.concat([riffChunk("VP8X", vp8x), riffChunk("VP8 ", Buffer.alloc(11, 3)), riffChunk("EXIF", Buffer.from("GPS-1", "latin1")), riffChunk("XMP ", Buffer.from("<x/>", "latin1"))]);
  const head = Buffer.alloc(12);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(4 + body.length, 4);
  head.write("WEBP", 8, "latin1");
  const w = stripImageMetadata(Buffer.concat([head, body]), "image/webp");
  assert.ok(w.removed);
  assert.ok(!w.buffer.includes(Buffer.from("GPS-1", "latin1")));
  assert.equal(w.buffer.readUInt32LE(4), w.buffer.length - 8, "tamaño RIFF corregido");
  assert.equal(w.buffer[20] & 0x0c, 0, "marcas EXIF/XMP apagadas");
  assert.equal(w.buffer[20] & 0x10, 0x10, "las demás marcas se conservan");
  assert.equal(validateImagingFile(w.buffer).ok, true);
});

test("DICOM y HEIC: se reconocen y responden con su código", () => {
  const dcm = Buffer.concat([Buffer.alloc(128), Buffer.from("DICM", "latin1"), Buffer.alloc(20)]);
  assert.ok(isDicom(dcm));
  const v = validateImagingFile(dcm);
  assert.ok(!v.ok && v.status === 415 && v.code === "DICOM_USE_IMPORTER");
  const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic", "latin1"), Buffer.alloc(16)]);
  const h = validateImagingFile(heic);
  assert.ok(!h.ok && h.code === "HEIC_NOT_SUPPORTED");
});

test("comparar: solo zonas con dos fotos o más (y con imagen visible)", () => {
  const base = { studyName: "x", studiedAt: "2026-01-01", doctorName: "d", status: "pendiente", observation: null };
  const list = [
    { ...base, id: "1", kind: "PHOTO", zone: "Rostro", imageUrl: "/a" },
    { ...base, id: "2", kind: "PHOTO", zone: "Rostro", imageUrl: "/b" },
    { ...base, id: "3", kind: "PHOTO", zone: "Mano", imageUrl: "/c" },
    { ...base, id: "4", kind: "XRAY", zone: "Mano", imageUrl: "/d" },
    { ...base, id: "5", kind: "PHOTO", zone: "Mano", imageUrl: null },
  ];
  const zones = comparableZones(list);
  assert.deepEqual(zones, ["Rostro"]);
});

test("consentimiento de fotos: se registra una vez, con quién lo da y su relación", async (t) => {
  if (!dbOk || !patientId) return t.skip("base no disponible");
  assert.equal(await hasPhotoConsent(CENTRO, patientId), false);
  const a = await recordPhotoConsent({ clinicId: CENTRO, patientId, signerName: "María Prueba", relation: "Madre", actorId: ACTOR });
  const b = await recordPhotoConsent({ clinicId: CENTRO, patientId, signerName: "Otra", actorId: ACTOR });
  assert.equal(a.id, b.id, "no se duplica");
  assert.equal(await hasPhotoConsent(CENTRO, patientId), true);
  const row = await prisma.patientConsent.findUnique({ where: { id: a.id } });
  assert.equal(row?.scope, "PHOTOS");
  assert.equal(row?.signerName, "María Prueba (Madre)");
  assert.match(row?.textSnapshot ?? "", /fotografías clínicas/);
  // Otra sede no ve el consentimiento.
  assert.equal(await hasPhotoConsent("seed_cm_clinic_norte", patientId), false);
});

test("HTTP: consentimientos y descarga requieren sesión", async (t) => {
  const res = await fetch(`${BASE_URL}/api/patients/x/consents`, { redirect: "manual" }).catch(() => null);
  if (!res) return t.skip("servidor no disponible");
  assert.ok([401, 403].includes(res.status), `status ${res.status}`);
  const dl = await fetch(`${BASE_URL}/api/patients/x/imaging/y/file?download=1`, { redirect: "manual" }).catch(() => null);
  if (dl) assert.ok([401, 403].includes(dl.status), `descarga ${dl.status}`);
});
