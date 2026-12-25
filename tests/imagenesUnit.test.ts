// Imágenes y exámenes: qué es cada archivo, cómo se llama, qué tan confiable es una medida y qué miniatura se acepta.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cameraNotes, closestPath, fitWithin, looksGray, looksLikeManual, nameFromFile, sniffFile } from "../src/lib/imaging/picture";
import { hasSlices, imageTypeName, isScanner, isXray, modalityName, studyTitle, studyTypeName } from "../src/lib/imaging/modality";
import { measureLines, measureScale } from "../src/lib/imaging/scale";
import { THUMB_MAX_BYTES, acceptThumb, makeThumb } from "../src/lib/imaging/thumbnail";

/** JPG mínimo con lo que anota la cámara: giro y fecha, en cualquiera de los dos órdenes de bytes. */
function jpgWithNotes({ turn, date, little = true }: { turn?: number; date?: string; little?: boolean }) {
  const tiff: number[] = [];
  const u16 = (n: number) => (little ? [n & 255, n >> 8] : [n >> 8, n & 255]);
  const u32 = (n: number) => (little ? [...u16(n & 0xffff), ...u16(n >>> 16)] : [...u16(n >>> 16), ...u16(n & 0xffff)]);
  const text = date ? [...Array.from(Buffer.from(`${date} 10:20:30\0`, "latin1"))] : [];
  const main = [...(turn ? [[0x0112, 3, 1, [...u16(turn), 0, 0]]] : []), ...(date ? [[0x8769, 4, 1, null]] : [])] as Array<[number, number, number, number[] | null]>;
  const mainSize = 2 + main.length * 12 + 4;
  const exifAt = 8 + mainSize;
  tiff.push(...Array.from(Buffer.from(little ? "II" : "MM")), ...u16(42), ...u32(8), ...u16(main.length));
  for (const [tag, type, count, value] of main) tiff.push(...u16(tag), ...u16(type), ...u32(count), ...(value ?? u32(exifAt)));
  tiff.push(...u32(0));
  if (date) tiff.push(...u16(1), ...u16(0x9003), ...u16(2), ...u32(text.length), ...u32(exifAt + 18), ...u32(0), ...text);
  const body = [...Array.from(Buffer.from("Exif\0\0", "latin1")), ...tiff];
  const size = body.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, size >> 8, size & 255, ...body, 0xff, 0xda, 0, 2, 1, 2, 0xff, 0xd9]);
}

test("reconoce el archivo por su contenido, no por su nombre", () => {
  assert.equal(sniffFile(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "jpg");
  assert.equal(sniffFile(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])), "png");
  assert.equal(sniffFile(new Uint8Array(Buffer.from("%PDF-1.7"))), "pdf");
  assert.equal(sniffFile(new Uint8Array(Buffer.from("PK\u0003\u0004aaaa"))), "zip");
  assert.equal(sniffFile(new Uint8Array(Buffer.from("\0\0\0\u0018ftypheic\0\0", "latin1"))), "heic");
  assert.equal(sniffFile(new Uint8Array(Buffer.from("<html><script>"))), "other");
  assert.equal(sniffFile(new Uint8Array()), "other");
});

test("lee el giro y la fecha que anotó la cámara, y no se cae con un archivo raro", () => {
  assert.deepEqual(cameraNotes(jpgWithNotes({ turn: 6, date: "2026:11:03" })), { orientation: 6, date: "2026-11-03" });
  assert.deepEqual(cameraNotes(jpgWithNotes({ turn: 8, date: "2026:11:03", little: false })), { orientation: 8, date: "2026-11-03" });
  assert.deepEqual(cameraNotes(jpgWithNotes({ turn: 3 })), { orientation: 3, date: null });
  assert.deepEqual(cameraNotes(jpgWithNotes({ turn: 99, date: "0000:00:00" })), { orientation: 1, date: null }, "valores imposibles");
  assert.deepEqual(cameraNotes(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2])), { orientation: 1, date: null });
  // Cortado a la mitad en cualquier punto: nunca lanza.
  const whole = jpgWithNotes({ turn: 6, date: "2026:11:03" });
  for (let n = 0; n < whole.length; n++) assert.doesNotThrow(() => cameraNotes(whole.subarray(0, n)));
});

test("distingue una radiografía en JPG de una foto por el color", () => {
  const rgba = (r: number, g: number, b: number) => Array.from({ length: 4000 }, (_, i) => [r, g, b, 255][i % 4]);
  assert.equal(looksGray(rgba(120, 120, 124)), true);
  assert.equal(looksGray(rgba(205, 160, 140)), false, "piel");
  assert.equal(looksGray([]), false);
});

test("el nombre sale del archivo solo si dice algo", () => {
  assert.equal(nameFromFile("Hemograma_completo.pdf"), "Hemograma completo");
  assert.equal(nameFromFile("CD/INFORME RODILLA DERECHA.PDF"), "Informe rodilla derecha");
  for (const junk of ["IMG_20261103_101500.jpg", "WhatsApp Image 2026-11-03 at 10.15.22.jpeg", "DSC00012.JPG", "20261103_1015.jpg", "photo.jpg", "a81bc81bdead4e5dabff90865d1e13b1.png", "Screenshot 2026-11-03.png"]) {
    assert.equal(nameFromFile(junk), "", junk);
  }
});

test("achica sin deformar y nunca agranda", () => {
  assert.deepEqual(fitWithin(6000, 4000, 3200), { width: 3200, height: 2133 });
  assert.deepEqual(fitWithin(800, 600, 3200), { width: 800, height: 600 });
});

test("el informe se amarra a las imágenes que tiene al lado; los manuales no", () => {
  const options = [
    { path: "CD/ESTUDIO1/IM1", value: "uno" },
    { path: "CD/ESTUDIO2/IM1", value: "dos" },
  ];
  assert.equal(closestPath("CD/ESTUDIO2/informe.pdf", options), "dos");
  assert.equal(closestPath("CD/informe.pdf", options), "uno");
  assert.equal(closestPath("informe.pdf", []), null);
  assert.equal(looksLikeManual("CD/VISOR/Manual_de_usuario.pdf"), true);
  assert.equal(looksLikeManual("CD/informe rodilla.pdf"), false);
});

test("en pantalla van palabras, no siglas", () => {
  assert.equal(modalityName("CR"), "Radiografía");
  assert.equal(modalityName("ct"), "Escáner");
  assert.equal(modalityName("ZZ"), "Imagen");
  assert.equal(studyTypeName(["CT", "SR", "SC"]), "Escáner");
  assert.equal(studyTypeName(["CR", "DX"]), "Radiografía");
  assert.equal(studyTitle("RODILLA DERECHA", ["CR"]), "Rodilla derecha");
  assert.equal(studyTitle("TC TORAX AP", ["CT"]), "TC tórax AP");
  assert.equal(studyTitle("", ["MR"]), "Resonancia");
  assert.equal(studyTitle("Estudio DICOM", ["US"]), "Ecografía");
  assert.equal(imageTypeName({ kind: "EXAM_PDF" }), "Examen en PDF");
  assert.equal(imageTypeName({ kind: "DICOM", dicom: { modalities: ["MR"] } }), "Resonancia");
  assert.ok(isScanner("CT") && !isScanner("MR") && hasSlices("MR") && !hasSlices("CR") && isXray("PX"));
});

test("la medida dice qué tan confiable es", () => {
  assert.equal(measureScale({ modality: "CT", pixelSpacing: [0.5, 0.5] }).level, "real");
  assert.equal(measureScale({ modality: "CR", imagerPixelSpacing: [0.15, 0.15] }).level, "approx", "placa sin calibrar");
  assert.equal(measureScale({ modality: "CR", pixelSpacing: [0.14, 0.14], calibrationType: "FIDUCIAL" }).level, "real");
  assert.equal(measureScale({ modality: "CR" }).level, "none");
  assert.equal(measureScale({ modality: "CT", pixelSpacing: [0, 0] }).level, "none", "una escala en cero no es escala");
  const magnified = measureScale({ modality: "DX", imagerPixelSpacing: [0.2, 0.2], magnification: 1.25 });
  assert.equal(magnified.level, "approx");
  assert.ok(Math.abs(magnified.spacing![0] - 0.16) < 1e-9);
});

test("el texto de una medida no promete lo que no sabe", () => {
  assert.deepEqual(measureLines("Length", { length: 52.34, unit: "mm" }, "real", true), ["52,3 mm"]);
  assert.deepEqual(measureLines("Length", { length: 52.34, unit: "mm" }, "approx", false), ["52,3 mm aprox."]);
  assert.deepEqual(measureLines("Length", { length: 420, unit: "px" }, "none", false), ["420 puntos"]);
  assert.deepEqual(measureLines("Angle", { angle: 12 }, "none", false), ["12°"]);
  assert.deepEqual(measureLines("Probe", { value: 40 }, "real", false), [], "la densidad solo existe en un escáner");
  assert.deepEqual(measureLines("Probe", { value: 40.4 }, "real", true), ["Densidad 40 HU"]);
});

test("la miniatura conserva la proporción y respeta el negativo", () => {
  const pixels = Array.from({ length: 40 * 20 }, (_, i) => (i % 40 < 20 ? 0 : 1000));
  const thumb = makeThumb({ rows: 20, columns: 40, pixels, components: 1 }, 20)!;
  assert.deepEqual([thumb.width, thumb.height], [20, 10]);
  assert.ok(thumb.rgba[0] < 10 && thumb.rgba[19 * 4] > 245);
  const inverted = makeThumb({ rows: 20, columns: 40, pixels, components: 1, invert: true }, 20)!;
  assert.ok(inverted.rgba[0] > 245);
  assert.equal(makeThumb({ rows: 20, columns: 40, pixels: [1, 2], components: 1 }), null, "imagen cortada");
});

test("solo se guarda una miniatura JPG de verdad y chica", () => {
  const ok = `data:image/jpeg;base64,/9j/${"A".repeat(400)}`;
  assert.ok(acceptThumb(ok));
  assert.equal(acceptThumb(`data:image/svg+xml;base64,/9j/${"A".repeat(400)}`), null);
  assert.equal(acceptThumb(`data:image/jpeg;base64,PHN2${"A".repeat(400)}`), null, "no empieza como un JPG");
  assert.equal(acceptThumb(`data:image/jpeg;base64,/9j/${"A".repeat(THUMB_MAX_BYTES * 2)}`), null);
  assert.equal(acceptThumb(null), null);
});
