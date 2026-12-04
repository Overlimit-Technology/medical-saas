import { jsPDF } from "jspdf";
import { pdfSafe, type Block, type Run } from "@/lib/documents/documentTemplate";

/**
 * PA07 · Genera el PDF de un documento en el servidor: membrete (logo, nombre y datos de la sede, color de marca),
 * título, el texto en bloques (títulos, párrafos, listas, negrita y cursiva, saltos de página), firma y pie con la
 * página. Sin logo, el membrete queda solo con el nombre. Devuelve los bytes del PDF.
 */

export type LetterheadInput = {
  name: string;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  brandColor?: string | null;
  logo?: Buffer | null;
};

export type SignerInput = { name: string; detail?: string | null; signature?: Buffer | null };

const MARGIN = 20;
const BOTTOM = 22;
const FONT = "helvetica";

function imageFormat(buf: Buffer | null | undefined): "PNG" | "JPEG" | null {
  if (!buf || buf.length < 8) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "PNG";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "JPEG";
  return null;
}

function rgb(hex: string | null | undefined): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? "");
  if (!m) return [13, 148, 136];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function styleOf(r: { bold: boolean; italic: boolean }) {
  return r.bold && r.italic ? "bolditalic" : r.bold ? "bold" : r.italic ? "italic" : "normal";
}

/** Dibuja una imagen dentro de una caja respetando su proporción. Devuelve el alto usado (0 si no se pudo). */
function drawImage(doc: jsPDF, buf: Buffer | null | undefined, x: number, y: number, maxW: number, maxH: number): { w: number; h: number } {
  const format = imageFormat(buf);
  if (!format || !buf) return { w: 0, h: 0 };
  try {
    const data = new Uint8Array(buf);
    const props = doc.getImageProperties(data);
    const scale = Math.min(maxW / props.width, maxH / props.height);
    const w = props.width * scale;
    const h = props.height * scale;
    doc.addImage(data, format, x, y, w, h);
    return { w, h };
  } catch {
    return { w: 0, h: 0 };
  }
}

type Word = { text: string; style: string; space: boolean; newline?: boolean };

/** Parte los tramos en palabras (conservando si llevan espacio antes) y los saltos de línea. */
function words(runs: Run[]): Word[] {
  const out: Word[] = [];
  let pendingSpace = false;
  for (const r of runs) {
    const style = styleOf(r);
    const text = pdfSafe(r.text);
    for (const part of text.split(/(\n| +)/)) {
      if (!part) continue;
      if (part === "\n") {
        out.push({ text: "", style, space: false, newline: true });
        pendingSpace = false;
      } else if (/^ +$/.test(part)) pendingSpace = true;
      else {
        out.push({ text: part, style, space: pendingSpace });
        pendingSpace = false;
      }
    }
  }
  return out;
}

export function renderDocumentPdf(input: { letterhead: LetterheadInput; title: string; blocks: Block[]; signer?: SignerInput | null; draft?: boolean; issuedLabel?: string }): Buffer {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const contentW = pageW - MARGIN * 2;
  const brand = rgb(input.letterhead.brandColor);
  let y = MARGIN;

  const newPage = () => {
    doc.addPage();
    y = MARGIN;
  };
  const room = (h: number) => {
    if (y + h > pageH - BOTTOM) newPage();
  };

  // Membrete: logo a la izquierda y los datos de la sede al lado (o solo los datos si no hay logo).
  const logo = drawImage(doc, input.letterhead.logo, MARGIN, y, 38, 18);
  const textX = logo.w ? MARGIN + logo.w + 6 : MARGIN;
  doc.setFont(FONT, "bold");
  doc.setFontSize(12);
  doc.setTextColor(30, 30, 30);
  doc.text(pdfSafe(input.letterhead.name), textX, y + 5);
  doc.setFont(FONT, "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(110, 110, 110);
  const contact = [input.letterhead.address, [input.letterhead.phone, input.letterhead.email].filter(Boolean).join(" · ")].filter((s) => s && s.trim());
  contact.forEach((line, i) => doc.text(pdfSafe(String(line)), textX, y + 10 + i * 4));
  y += Math.max(logo.h, 10 + contact.length * 4) + 4;
  doc.setDrawColor(brand[0], brand[1], brand[2]);
  doc.setLineWidth(0.6);
  doc.line(MARGIN, y, pageW - MARGIN, y);
  y += 9;

  if (input.draft) {
    doc.setFont(FONT, "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(180, 83, 9);
    doc.text("VISTA PREVIA · NO ES UN DOCUMENTO EMITIDO", pageW / 2, y - 3, { align: "center" });
  }

  doc.setFont(FONT, "bold");
  doc.setFontSize(15);
  doc.setTextColor(20, 20, 20);
  for (const line of doc.splitTextToSize(pdfSafe(input.title), contentW) as string[]) {
    doc.text(line, pageW / 2, y, { align: "center" });
    y += 7;
  }
  if (input.issuedLabel) {
    doc.setFont(FONT, "normal");
    doc.setFontSize(9);
    doc.setTextColor(110, 110, 110);
    doc.text(pdfSafe(input.issuedLabel), pageW / 2, y, { align: "center" });
    y += 5;
  }
  y += 4;

  // Cuerpo.
  let prevKind: string | null = null;
  for (const block of input.blocks) {
    if (block.kind === "pagebreak") {
      newPage();
      prevKind = null;
      continue;
    }
    if (prevKind === "li" && block.kind !== "li") y += 2;
    prevKind = block.kind;
    const size = block.kind === "h2" ? 13 : block.kind === "h3" ? 11.5 : 10.5;
    const lh = size * 0.5;
    const forceBold = block.kind === "h2" || block.kind === "h3";
    const indent = block.kind === "li" ? 6 + block.depth * 6 : 0;
    const width = contentW - indent;
    if (forceBold) y += 2;
    doc.setFontSize(size);
    doc.setTextColor(30, 30, 30);

    const ws = words(block.runs).map((w) => ({ ...w, style: forceBold ? (w.style.includes("italic") ? "bolditalic" : "bold") : w.style }));
    const lines: { text: string; style: string; x: number; w: number }[][] = [];
    let line: { text: string; style: string; x: number; w: number }[] = [];
    let lineW = 0;
    const flush = () => {
      lines.push(line);
      line = [];
      lineW = 0;
    };
    for (const w of ws) {
      if (w.newline) {
        flush();
        continue;
      }
      doc.setFont(FONT, w.style);
      const spaceW = w.space && line.length ? doc.getTextWidth(" ") : 0;
      let wordW = doc.getTextWidth(w.text);
      // Palabra más larga que la línea: se corta a la fuerza.
      let text = w.text;
      while (wordW > width) {
        let cut = text.length - 1;
        while (cut > 1 && doc.getTextWidth(text.slice(0, cut)) > width) cut--;
        if (line.length) flush();
        line.push({ text: text.slice(0, cut), style: w.style, x: 0, w: doc.getTextWidth(text.slice(0, cut)) });
        flush();
        text = text.slice(cut);
        wordW = doc.getTextWidth(text);
      }
      if (lineW + spaceW + wordW > width && line.length) {
        flush();
        line.push({ text, style: w.style, x: 0, w: wordW });
        lineW = wordW;
      } else {
        line.push({ text, style: w.style, x: lineW + spaceW, w: wordW });
        lineW += spaceW + wordW;
      }
    }
    if (line.length || !lines.length) flush();

    lines.forEach((ln, i) => {
      room(lh);
      const used = ln.length ? ln[ln.length - 1].x + ln[ln.length - 1].w : 0;
      const offset = block.align === "center" ? (width - used) / 2 : block.align === "right" ? width - used : 0;
      const baseX = MARGIN + indent + offset;
      if (block.kind === "li" && i === 0) {
        doc.setFont(FONT, "normal");
        doc.text(block.marker, MARGIN + indent - 5, y + lh * 0.8);
      }
      for (const seg of ln) {
        doc.setFont(FONT, seg.style);
        doc.text(seg.text, baseX + seg.x, y + lh * 0.8);
      }
      y += lh;
    });
    y += block.kind === "li" ? 1 : 2.5;
  }

  // Firma (la firma electrónica avanzada llega con PA05; aquí queda el espacio y el nombre).
  if (input.signer) {
    room(40);
    y += 14;
    const centerX = pageW / 2;
    const sig = drawImage(doc, input.signer.signature, centerX - 25, y - 2, 50, 18);
    y += sig.h ? sig.h - 2 : 8;
    doc.setDrawColor(120, 120, 120);
    doc.setLineWidth(0.3);
    doc.line(centerX - 35, y, centerX + 35, y);
    doc.setFont(FONT, "bold");
    doc.setFontSize(10);
    doc.setTextColor(30, 30, 30);
    doc.text(pdfSafe(input.signer.name), centerX, y + 5, { align: "center" });
    if (input.signer.detail) {
      doc.setFont(FONT, "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(110, 110, 110);
      doc.text(pdfSafe(input.signer.detail), centerX, y + 9.5, { align: "center" });
    }
  }

  // Pie en cada página.
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont(FONT, "normal");
    doc.setFontSize(8);
    doc.setTextColor(140, 140, 140);
    doc.text(pdfSafe(`${input.letterhead.name} · Página ${i} de ${pages}`), pageW / 2, pageH - 10, { align: "center" });
  }

  return Buffer.from(doc.output("arraybuffer"));
}
