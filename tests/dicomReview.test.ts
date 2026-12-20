// 4.2 · Visor DICOM completo: mediciones guardadas (qué se guarda y cómo se reabre), anonimización de la exportación,
// permiso para compartir con el paciente y cuándo una serie sirve para MPR.
import assert from "node:assert/strict";
import test from "node:test";
import { anonymizeDicom, AnonymizeError } from "../src/lib/imaging/dicomAnonymize";
import { parseDicomHeader } from "../src/lib/imaging/dicomHeader";
import {
  canEditAnnotation,
  canShareStudy,
  imageIdFor,
  imageRefOf,
  portalCanSeeStudy,
  sanitizeAnnotation,
  toCornerstoneAnnotation,
  volumeSuitability,
  MAX_ANNOTATION_BYTES,
} from "../src/lib/imaging/viewerAnnotations";

// ── DICOM mínimo (Explicit VR Little Endian) para probar la anonimización ─────────────────────────────────────────
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const pad = (s: string) => (s.length % 2 ? s + " " : s);
const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
const el = (g: number, e: number, vr: string, value: string) => {
  const v = ascii(pad(value));
  return [...u16(g), ...u16(e), ...ascii(vr), ...u16(v.length), ...v];
};
const sq = (g: number, e: number, items: number[][]) => {
  const body = items.flatMap((it) => [...u16(0xfffe), ...u16(0xe000), ...u32(it.length), ...it]);
  return [...u16(g), ...u16(e), ...ascii("SQ"), 0, 0, ...u32(body.length), ...body];
};
function sampleDicom(burnedIn = "NO", ts = "1.2.840.10008.1.2.1") {
  const meta = [...el(0x0002, 0x0010, "UI", ts + "\0".repeat(ts.length % 2))];
  const ds = [
    ...el(0x0008, 0x0016, "UI", "1.2.840.10008.5.1.4.1.1.2"),
    ...el(0x0008, 0x0018, "UI", "1.2.3.4.5.6"),
    ...el(0x0008, 0x0060, "CS", "CT"),
    ...el(0x0008, 0x0080, "LO", "CLINICA MUNAY"),
    ...el(0x0008, 0x0090, "PN", "SOTO^ANA"),
    ...el(0x0010, 0x0010, "PN", "PEREZ^JUAN"),
    ...el(0x0010, 0x0020, "LO", "12345678"),
    ...el(0x0010, 0x0030, "DA", "19800101"),
    ...sq(0x0010, 0x1002, [el(0x0010, 0x0020, "LO", "OTRO-ID1")]),
    ...el(0x0020, 0x000d, "UI", "1.2.3.4"),
    ...el(0x0020, 0x000e, "UI", "1.2.3.4.5"),
    ...el(0x0028, 0x0301, "CS", burnedIn),
  ];
  return new Uint8Array([...new Array(128).fill(0), ...ascii("DICM"), ...meta, ...ds]);
}
const text = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join("");

test("4.2 · anonimizar: sin nombre, RUT, nacimiento, institución ni médico, también dentro de secuencias", () => {
  const original = sampleDicom();
  const { bytes, cleared, burnedIn } = anonymizeDicom(original);
  const out = text(bytes);
  for (const leak of ["PEREZ", "12345678", "19800101", "OTRO-ID1", "MUNAY", "SOTO"]) assert.ok(!out.includes(leak), `quedó ${leak}`);
  assert.equal(bytes.length, original.length, "mismo largo: la imagen no se toca");
  assert.ok(text(original).includes("PEREZ"), "no modifica el archivo original");
  const h = parseDicomHeader(bytes)!;
  assert.equal(h.patient.name, "ANONIMO");
  assert.equal(h.patient.id, null);
  assert.equal(h.modality, "CT", "lo técnico se conserva");
  assert.equal(h.studyInstanceUid, "1.2.3.4", "los UID se conservan para que siga siendo el mismo estudio");
  assert.ok(cleared.includes("Nombre del paciente") && cleared.includes("Institución"));
  assert.equal(burnedIn, false);
  assert.equal(anonymizeDicom(sampleDicom("YES")).burnedIn, true, "avisa si trae datos en los píxeles");
  assert.throws(() => anonymizeDicom(new Uint8Array([1, 2, 3])), AnonymizeError);
  assert.throws(() => anonymizeDicom(sampleDicom("NO", "1.2.840.10008.1.2.1.99")), /comprimido/);
});

// ── Mediciones guardadas ────────────────────────────────────────────────────────────────────────────────────────
const IMG = "wadouri:https://app.zensya.cl/api/imaging/dicom/instances/clinst00000001/file?frame=3";
const cs = (over: Record<string, unknown> = {}) => ({
  annotationUID: "a1b2c3d4-0001",
  metadata: { toolName: "Length", referencedImageId: IMG, viewPlaneNormal: [0, 0, 1], viewUp: [0, -1, 0], FrameOfReferenceUID: "1.2.3" },
  data: { handles: { points: [[0, 0, 0], [10, 0, 0]], activeHandleIndex: 1, textBox: { hasMoved: false, worldPosition: [5, 5, 0] } }, cachedStats: { "imageId:x": { length: 10 } }, label: "" },
  ...over,
});

test("4.2 · medición guardada: imagen como instancia y cuadro, sin URL ni estadísticas; se reabre igual", () => {
  assert.deepEqual(imageRefOf(IMG), { instanceId: "clinst00000001", frame: 3 });
  assert.deepEqual(imageRefOf("wadouri:https://x/api/portal/munay/imagenes/instancias/clinst00000002"), { instanceId: "clinst00000002", frame: 0 });
  assert.equal(imageRefOf("wadouri:https://otro.cl/imagen.dcm"), null);

  const stored = sanitizeAnnotation(cs(), "series0000001")!;
  assert.ok(stored);
  assert.deepEqual(stored.ref, { instanceId: "clinst00000001", frame: 3 });
  assert.ok(!JSON.stringify(stored).includes("https://"), "no guarda la URL");
  assert.ok(!JSON.stringify(stored).includes("cachedStats"), "las estadísticas se recalculan al abrir");

  const back = toCornerstoneAnnotation(stored, imageIdFor("https://app/api/imaging/dicom/instances/{id}/file", stored.ref, 5));
  assert.equal(back.metadata.referencedImageId, "wadouri:https://app/api/imaging/dicom/instances/clinst00000001/file?frame=3");
  assert.deepEqual(back.data.handles.points, [[0, 0, 0], [10, 0, 0]]);
  assert.equal(back.invalidated, true);
  assert.deepEqual(sanitizeAnnotation({ ...stored }, "series0000001"), stored, "lo guardado vuelve a pasar la validación igual");
  assert.equal(imageIdFor("https://p/api/portal/s/imagenes/instancias/{id}", { instanceId: "abcdefgh1", frame: 0 }, 1), "wadouri:https://p/api/portal/s/imagenes/instancias/abcdefgh1");
});

test("4.2 · medición inválida no se guarda: herramienta desconocida, sin puntos, sin imagen o demasiado grande", () => {
  assert.equal(sanitizeAnnotation(cs({ metadata: { toolName: "Brush", referencedImageId: IMG } }), "s"), null);
  assert.equal(sanitizeAnnotation(cs({ data: { handles: { points: [["x"]] } } }), "s"), null);
  assert.equal(sanitizeAnnotation(cs({ metadata: { toolName: "Length", referencedImageId: "wadouri:https://otro/x.dcm" } }), "s"), null);
  assert.equal(sanitizeAnnotation(cs({ annotationUID: "<script>" }), "s"), null);
  const huge = Array.from({ length: 30000 }, (_, i) => [i, i, 0]);
  assert.equal(sanitizeAnnotation(cs({ metadata: { toolName: "PlanarFreehandROI", referencedImageId: IMG }, data: { handles: { points: [] }, contour: { polyline: huge, closed: true } } }), "s") === null, true, `más de ${MAX_ANNOTATION_BYTES} bytes`);
  const free = sanitizeAnnotation(cs({ metadata: { toolName: "PlanarFreehandROI", referencedImageId: IMG }, data: { handles: { points: [] }, contour: { polyline: [[0, 0, 0], [1, 0, 0], [1, 1, 0]], closed: true } } }), "s");
  assert.equal(free?.data.contour?.polyline.length, 3, "la mano alzada se guarda por su contorno");
  const arrow = sanitizeAnnotation(cs({ metadata: { toolName: "ArrowAnnotate", referencedImageId: IMG }, data: { handles: { points: [[0, 0, 0], [1, 1, 0]] }, text: "Fractura\u0000 distal" } }), "s");
  assert.equal(arrow?.data.text, "Fractura  distal", "el texto se limpia de caracteres de control");
});

test("4.2 · autoría: solo quien midió o un administrador cambia o borra", () => {
  assert.equal(canEditAnnotation({ userId: "u1", role: "DOCTOR" }, "u1"), true);
  assert.equal(canEditAnnotation({ userId: "u2", role: "DOCTOR" }, "u1"), false);
  assert.equal(canEditAnnotation({ userId: "u2", role: "ADMIN" }, "u1"), true);
});

test("4.2 · compartir con el paciente: profesional o administrador con acceso clínico; el portal ve solo lo suyo y compartido", () => {
  assert.equal(canShareStudy({ role: "DOCTOR", canSeeClinical: true }), true);
  assert.equal(canShareStudy({ role: "ADMIN", canSeeClinical: true }), true);
  assert.equal(canShareStudy({ role: "SECRETARY", canSeeClinical: true }), false);
  assert.equal(canShareStudy({ role: "DOCTOR", canSeeClinical: false }), false);
  const study = { patientId: "p1", portalSharedAt: new Date(), deletedAt: null, status: "READY" };
  assert.equal(portalCanSeeStudy(study, "p1"), true);
  assert.equal(portalCanSeeStudy(study, "p2"), false, "otro paciente");
  assert.equal(portalCanSeeStudy({ ...study, portalSharedAt: null }, "p1"), false, "por defecto no se comparte");
  assert.equal(portalCanSeeStudy({ ...study, deletedAt: new Date() }, "p1"), false);
  assert.equal(portalCanSeeStudy({ ...study, status: "UPLOADING" }, "p1"), false);
});

test("4.2 · MPR: solo series volumétricas de TC o RM con cortes parejos", () => {
  const slice = (z: number, over: Record<string, unknown> = {}) => ({ rows: 512, columns: 512, orientation: [1, 0, 0, 0, 1, 0], position: [0, 0, z], modality: "CT", ...over });
  const ok = volumeSuitability(Array.from({ length: 40 }, (_, i) => slice(i * 2.5)));
  assert.deepEqual(ok, { ok: true, spacing: 2.5 });
  assert.equal(volumeSuitability(Array.from({ length: 5 }, (_, i) => slice(i))).ok, false, "pocos cortes");
  assert.equal(volumeSuitability(Array.from({ length: 20 }, (_, i) => slice(i, { modality: "CR" }))).ok, false, "radiografía");
  const gap = Array.from({ length: 20 }, (_, i) => slice(i < 10 ? i : i + 15));
  const r = volumeSuitability(gap);
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.reason : "", /separación/);
  assert.equal(volumeSuitability(Array.from({ length: 20 }, (_, i) => slice(i, i === 3 ? { rows: 256 } : {}))).ok, false, "tamaños distintos");
  assert.equal(volumeSuitability(Array.from({ length: 20 }, (_, i) => slice(i, { position: null }))).ok, false, "sin posición");
});
