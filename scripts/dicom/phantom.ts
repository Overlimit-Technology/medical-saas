/**
 * PA18 · Generador de estudios DICOM SINTÉTICOS (fantoma) para pruebas y demos. No usa datos de personas reales.
 *
 * Escribe DICOM Part 10 en Explicit VR Little Endian, sin compresión: una serie de TC de N cortes (un cuerpo con
 * hueso que cambia de forma de corte a corte) y, opcional, una radiografía simple (CR) de un solo cuadro.
 *
 * Uso:
 *   npx tsx scripts/dicom/phantom.ts --out=.noche/dicom-fantoma [--slices=40] [--size=256] [--zip]
 *     [--name="PRUEBA^PACIENTE"] [--id=11111111-1] [--birth=19800101] [--sex=M]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { zipSync } from "fflate";
import path from "node:path";

type Value = { vr: string; value: string | number | Array<string | number> | Uint8Array };
type Element = { tag: number; vr: string; bytes: Uint8Array };

const LONG_VRS = new Set(["OB", "OW", "OF", "SQ", "UT", "UN", "UC", "UR", "OD", "OL", "OV"]);
const enc = new TextEncoder();

function valueBytes(vr: string, value: Value["value"]): Uint8Array {
  if (value instanceof Uint8Array) {
    if (value.length % 2 === 0) return value;
    const out = new Uint8Array(value.length + 1);
    out.set(value);
    return out;
  }
  if (vr === "US") {
    const arr = (Array.isArray(value) ? value : [value]).map(Number);
    const b = new Uint8Array(arr.length * 2);
    const dv = new DataView(b.buffer);
    arr.forEach((n, i) => dv.setUint16(i * 2, n, true));
    return b;
  }
  if (vr === "UL") {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, Number(value), true);
    return b;
  }
  const s = Array.isArray(value) ? value.join("\\") : String(value);
  let b = enc.encode(s);
  if (b.length % 2 === 1) {
    const out = new Uint8Array(b.length + 1);
    out.set(b);
    out[b.length] = vr === "UI" ? 0 : 0x20;
    b = out;
  }
  return b;
}

function element(tag: number, vr: string, value: Value["value"]): Element {
  return { tag, vr, bytes: valueBytes(vr, value) };
}

function encodeElements(elements: Element[]): Uint8Array {
  const sorted = [...elements].sort((a, b) => a.tag - b.tag);
  const chunks: Uint8Array[] = [];
  for (const el of sorted) {
    const long = LONG_VRS.has(el.vr);
    const head = new Uint8Array(long ? 12 : 8);
    const dv = new DataView(head.buffer);
    dv.setUint16(0, el.tag >>> 16, true);
    dv.setUint16(2, el.tag & 0xffff, true);
    head[4] = el.vr.charCodeAt(0);
    head[5] = el.vr.charCodeAt(1);
    if (long) dv.setUint32(8, el.bytes.length, true);
    else dv.setUint16(6, el.bytes.length, true);
    chunks.push(head, el.bytes);
  }
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

export type PhantomPatient = { name: string; id: string; birthDate: string; sex: string };

export function dicomFile(input: { sopClassUid: string; sopInstanceUid: string; dataset: Element[] }): Uint8Array {
  const TS = "1.2.840.10008.1.2.1";
  const metaBody = encodeElements([
    element(0x00020001, "OB", new Uint8Array([0, 1])),
    element(0x00020002, "UI", input.sopClassUid),
    element(0x00020003, "UI", input.sopInstanceUid),
    element(0x00020010, "UI", TS),
    element(0x00020012, "UI", "1.2.826.0.1.3680043.10.1491.1"),
  ]);
  const groupLength = encodeElements([element(0x00020000, "UL", metaBody.length)]);
  const body = encodeElements(input.dataset);
  const out = new Uint8Array(132 + groupLength.length + metaBody.length + body.length);
  out.set(enc.encode("DICM"), 128);
  out.set(groupLength, 132);
  out.set(metaBody, 132 + groupLength.length);
  out.set(body, 132 + groupLength.length + metaBody.length);
  return out;
}

let uidCounter = 0;
export function newUid(root = "2.25"): string {
  uidCounter += 1;
  const rand = `${Math.floor(Math.random() * 1e15)}${String(Date.now() % 1000000).padStart(6, "0")}${uidCounter}`.replace(/^0+/, "") || "1";
  return `${root}.${rand}`;
}

function commonPatient(p: PhantomPatient, study: { uid: string; date: string; description: string; accession: string }): Element[] {
  return [
    element(0x00080005, "CS", "ISO_IR 192"),
    element(0x00080020, "DA", study.date),
    element(0x00080050, "SH", study.accession),
    element(0x00080080, "LO", "CLINICA FANTOMA"),
    element(0x00081030, "LO", study.description),
    element(0x00100010, "PN", p.name),
    element(0x00100020, "LO", p.id),
    element(0x00100030, "DA", p.birthDate),
    element(0x00100040, "CS", p.sex),
    element(0x0020000d, "UI", study.uid),
  ];
}

/** Serie de TC: `slices` cortes de `size`×`size`, 16 bits con signo, HU = valor - 1024. */
export function ctSeries(input: { patient: PhantomPatient; studyUid: string; studyDate?: string; slices?: number; size?: number; seriesNumber?: number }) {
  const slices = input.slices ?? 40;
  const size = input.size ?? 256;
  const seriesUid = newUid();
  const frameUid = newUid();
  const SOP = "1.2.840.10008.5.1.4.1.1.2";
  const files: Array<{ name: string; sopInstanceUid: string; bytes: Uint8Array }> = [];
  for (let z = 0; z < slices; z++) {
    const pixels = new Int16Array(size * size);
    const t = z / Math.max(1, slices - 1);
    const boneR = size * (0.08 + 0.1 * Math.sin(Math.PI * t));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x - size / 2) / (size * 0.42);
        const dy = (y - size / 2) / (size * 0.32);
        let hu = -1000; // aire
        if (dx * dx + dy * dy <= 1) hu = 40 + ((x * 7 + y * 13 + z) % 11) - 5; // partes blandas
        const bx = x - size / 2 - size * 0.12;
        const by = y - size / 2;
        if (bx * bx + by * by <= boneR * boneR) hu = 900; // hueso
        const lx = x - size / 2 + size * 0.18;
        if (lx * lx + by * by <= (size * 0.09) ** 2) hu = -800; // pulmón
        pixels[y * size + x] = hu + 1024;
      }
    }
    const sopInstanceUid = newUid();
    const dataset = [
      ...commonPatient(input.patient, { uid: input.studyUid, date: input.studyDate ?? "20261201", description: "TC TORAX FANTOMA", accession: "ACC-FANTOMA-1" }),
      element(0x00080016, "UI", SOP),
      element(0x00080018, "UI", sopInstanceUid),
      element(0x00080060, "CS", "CT"),
      element(0x0008103e, "LO", "AXIAL 1.0"),
      element(0x00180015, "CS", "CHEST"),
      element(0x00180050, "DS", "1.0"),
      element(0x0020000e, "UI", seriesUid),
      element(0x00200011, "IS", String(input.seriesNumber ?? 2)),
      element(0x00200013, "IS", String(z + 1)),
      element(0x00200032, "DS", ["-128", "-128", String(-z)]),
      element(0x00200037, "DS", ["1", "0", "0", "0", "1", "0"]),
      element(0x00200052, "UI", frameUid),
      element(0x00201041, "DS", String(-z)),
      element(0x00280002, "US", 1),
      element(0x00280004, "CS", "MONOCHROME2"),
      element(0x00280010, "US", size),
      element(0x00280011, "US", size),
      element(0x00280030, "DS", ["0.7", "0.7"]),
      element(0x00280100, "US", 16),
      element(0x00280101, "US", 16),
      element(0x00280102, "US", 15),
      element(0x00280103, "US", 1),
      element(0x00281050, "DS", "40"),
      element(0x00281051, "DS", "400"),
      element(0x00281052, "DS", "-1024"),
      element(0x00281053, "DS", "1"),
      element(0x7fe00010, "OW", new Uint8Array(pixels.buffer)),
    ];
    files.push({ name: `IM${String(z + 1).padStart(4, "0")}`, sopInstanceUid, bytes: dicomFile({ sopClassUid: SOP, sopInstanceUid, dataset }) });
  }
  return { seriesUid, files };
}

/** Radiografía simple (CR) de un cuadro, 16 bits sin signo. */
export function crImage(input: { patient: PhantomPatient; studyUid: string; studyDate?: string; size?: number }) {
  const size = input.size ?? 512;
  const SOP = "1.2.840.10008.5.1.4.1.1.1";
  const pixels = new Uint16Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const rib = Math.abs(Math.sin((y / size) * Math.PI * 9)) > 0.85 && Math.abs(x - size / 2) > size * 0.08 ? 900 : 0;
      const body = Math.abs(x - size / 2) < size * 0.4 ? 1200 : 200;
      pixels[y * size + x] = body + rib + ((x + y) % 17);
    }
  }
  const seriesUid = newUid();
  const sopInstanceUid = newUid();
  const dataset = [
    ...commonPatient(input.patient, { uid: input.studyUid, date: input.studyDate ?? "20261201", description: "TC TORAX FANTOMA", accession: "ACC-FANTOMA-1" }),
    element(0x00080016, "UI", SOP),
    element(0x00080018, "UI", sopInstanceUid),
    element(0x00080060, "CS", "CR"),
    element(0x0008103e, "LO", "TORAX PA"),
    element(0x0020000e, "UI", seriesUid),
    element(0x00200011, "IS", "1"),
    element(0x00200013, "IS", "1"),
    element(0x00280002, "US", 1),
    element(0x00280004, "CS", "MONOCHROME2"),
    element(0x00280010, "US", size),
    element(0x00280011, "US", size),
    element(0x00181164, "DS", ["0.2", "0.2"]),
    element(0x00280100, "US", 16),
    element(0x00280101, "US", 12),
    element(0x00280102, "US", 11),
    element(0x00280103, "US", 0),
    element(0x00281050, "DS", "1200"),
    element(0x00281051, "DS", "2400"),
    element(0x7fe00010, "OW", new Uint8Array(pixels.buffer)),
  ];
  return { seriesUid, file: { name: "CR0001", sopInstanceUid, bytes: dicomFile({ sopClassUid: SOP, sopInstanceUid, dataset }) } };
}

/** Un DICOMDIR mínimo (sin registros): sirve para probar que el importador lo ignora. */
export function emptyDicomdir(): Uint8Array {
  const SOP = "1.2.840.10008.1.3.10";
  const uid = newUid();
  return dicomFile({ sopClassUid: SOP, sopInstanceUid: uid, dataset: [element(0x00041130, "CS", "FANTOMA")] });
}

const isMain = process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/dicom/phantom.ts");
if (isMain) {
  const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=") ?? d;
  const out = path.resolve(arg("out", ".noche/dicom-fantoma"));
  const patient: PhantomPatient = { name: arg("name", "PRUEBA^PACIENTE"), id: arg("id", "11111111-1"), birthDate: arg("birth", "19800101"), sex: arg("sex", "M") };
  const studyUid = newUid();
  const ct = ctSeries({ patient, studyUid, slices: Number(arg("slices", "40")), size: Number(arg("size", "256")) });
  const cr = crImage({ patient, studyUid });
  mkdirSync(path.join(out, "DICOM", "S0001"), { recursive: true });
  mkdirSync(path.join(out, "DICOM", "S0002"), { recursive: true });
  writeFileSync(path.join(out, "DICOMDIR"), emptyDicomdir());
  writeFileSync(path.join(out, "AUTORUN.INF"), "[autorun]\r\nopen=viewer.exe\r\n");
  writeFileSync(path.join(out, "DICOM", "S0001", cr.file.name), cr.file.bytes);
  for (const f of ct.files) writeFileSync(path.join(out, "DICOM", "S0002", f.name), f.bytes);
  if (process.argv.includes("--zip")) {
    const entries: Record<string, Uint8Array> = { "ESTUDIO/DICOMDIR": emptyDicomdir(), [`ESTUDIO/DICOM/S0001/${cr.file.name}`]: cr.file.bytes };
    for (const f of ct.files) entries[`ESTUDIO/DICOM/S0002/${f.name}`] = f.bytes;
    writeFileSync(`${out}.zip`, zipSync(entries, { level: 6 }));
  }
  console.log(`Estudio fantoma en ${out} (${ct.files.length} cortes de TC + 1 CR). StudyInstanceUID ${studyUid}`);
}
