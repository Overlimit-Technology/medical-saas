import { jsPDF } from "jspdf";
import type { Block, Run, TableRow } from "@/lib/documents/documentTemplate";
import { needsPdfFont, setupPdfFont } from "@/lib/documents/pdfFont";
import { pdfFontData } from "@/server/documents/pdfFontFiles";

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

function imageFormat(buf: Buffer | null | undefined): "PNG" | "JPEG" | null {
  if (!buf || buf.length < 8) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "PNG";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "JPEG";
  return null;
}

export function rgb(hex: string | null | undefined): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? "");
  if (!m) return [13, 148, 136];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function styleOf(r: { bold: boolean; italic: boolean }) {
  return r.bold && r.italic ? "bolditalic" : r.bold ? "bold" : r.italic ? "italic" : "normal";
}

/** Dibuja una imagen dentro de una caja respetando su proporción. Devuelve el alto usado (0 si no se pudo). */
export function drawImage(doc: jsPDF, buf: Buffer | null | undefined, x: number, y: number, maxW: number, maxH: number): { w: number; h: number } {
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
function words(runs: Run[], safe: (text: string) => string): Word[] {
  const out: Word[] = [];
  let pendingSpace = false;
  for (const r of runs) {
    const style = styleOf(r);
    const text = safe(r.text);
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

/** Tabla simple (GC08: ítems de un presupuesto). Anchos en proporción; la última fila de totales puede ir en negrita. */
export type TableInput = {
  columns: { label: string; weight: number; align?: "left" | "right" }[];
  rows: string[][];
  totals?: { label: string; value: string; bold?: boolean }[];
};

export function renderDocumentPdf(input: {
  letterhead: LetterheadInput;
  title: string;
  blocks: Block[];
  table?: TableInput | null;
  after?: Block[];
  signer?: SignerInput | null;
  draft?: boolean;
  issuedLabel?: string;
}): Buffer {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  // F-007: con símbolos o letras fuera de Latin-1 se incrusta otra letra; si no, el PDF queda como siempre.
  const { letterhead: l, signer } = input;
  const content = JSON.stringify([l.name, l.address, l.phone, l.email, input.title, input.issuedLabel, input.blocks, input.table, input.after, signer?.name, signer?.detail]);
  const { font: FONT, safe } = setupPdfFont(doc, needsPdfFont(content) ? pdfFontData() : null);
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
  doc.text(safe(input.letterhead.name), textX, y + 5);
  doc.setFont(FONT, "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(110, 110, 110);
  const contact = [input.letterhead.address, [input.letterhead.phone, input.letterhead.email].filter(Boolean).join(" · ")].filter((s) => s && s.trim());
  contact.forEach((line, i) => doc.text(safe(String(line)), textX, y + 10 + i * 4));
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
  for (const line of doc.splitTextToSize(safe(input.title), contentW) as string[]) {
    doc.text(line, pageW / 2, y, { align: "center" });
    y += 7;
  }
  if (input.issuedLabel) {
    doc.setFont(FONT, "normal");
    doc.setFontSize(9);
    doc.setTextColor(110, 110, 110);
    doc.text(safe(input.issuedLabel), pageW / 2, y, { align: "center" });
    y += 5;
  }
  y += 4;

  /**
   * F-007 · Tabla escrita en la plantilla: columnas del mismo ancho, bordes finos y la fila de títulos con el color
   * de la sede (se repite si la tabla sigue en otra página). Una celda va en negrita si todo su texto lo está.
   */
  const drawTemplateTable = (rows: TableRow[]) => {
    const cols = Math.max(1, ...rows.map((r) => r.cells.length));
    const colW = contentW / cols;
    const pad = 1.6;
    const lh = 4.4;
    const textOf = (c: Run[]) => safe(c.map((r) => r.text).join("")).replace(/\n{3,}/g, "\n\n").trim();
    const allBold = (c: Run[]) => c.some((r) => r.text.trim()) && c.filter((r) => r.text.trim()).every((r) => r.bold);
    const layout = (row: TableRow) => {
      doc.setFontSize(9.5);
      const cells = Array.from({ length: cols }, (_, i) => {
        const c = row.cells[i] ?? [];
        const bold = row.header || allBold(c);
        doc.setFont(FONT, bold ? "bold" : "normal");
        return { bold, lines: doc.splitTextToSize(textOf(c), colW - pad * 2) as string[] };
      });
      return { cells, h: Math.max(1, ...cells.map((c) => c.lines.length)) * lh + 2.6 };
    };
    const paint = (row: TableRow, l: ReturnType<typeof layout>, shade: boolean) => {
      if (row.header) doc.setFillColor(brand[0], brand[1], brand[2]);
      else if (shade) doc.setFillColor(246, 246, 246);
      if (row.header || shade) doc.rect(MARGIN, y, contentW, l.h, "F");
      doc.setDrawColor(205, 205, 205);
      doc.setLineWidth(0.2);
      l.cells.forEach((c, i) => {
        const x = MARGIN + i * colW;
        doc.rect(x, y, colW, l.h, "S");
        doc.setFont(FONT, c.bold ? "bold" : "normal");
        doc.setFontSize(9.5);
        if (row.header) doc.setTextColor(255, 255, 255);
        else doc.setTextColor(30, 30, 30);
        c.lines.forEach((ln, k) => doc.text(ln, x + pad, y + 4.6 + k * lh));
      });
      y += l.h;
    };
    const head = rows[0]?.header ? rows[0] : null;
    y += 1;
    rows.forEach((row, r) => {
      const l = layout(row);
      if (y + l.h > pageH - BOTTOM) {
        newPage();
        if (head && row !== head) paint(head, layout(head), false);
      }
      paint(row, l, !row.header && r % 2 === 0);
    });
    doc.setTextColor(30, 30, 30);
    y += 3;
  };

  // Cuerpo.
  const drawBlocks = (list: Block[]) => {
    let prevKind: string | null = null;
    for (const block of list) {
      if (block.kind === "pagebreak") {
        newPage();
        prevKind = null;
        continue;
      }
      if (prevKind === "li" && block.kind !== "li") y += 2;
      prevKind = block.kind;
      if (block.kind === "table") {
        drawTemplateTable(block.rows);
        continue;
      }
      const size = block.kind === "h2" ? 13 : block.kind === "h3" ? 11.5 : 10.5;
      const lh = size * 0.5;
      const forceBold = block.kind === "h2" || block.kind === "h3";
      const indent = block.kind === "li" ? 6 + block.depth * 6 : 0;
      const width = contentW - indent;
      if (forceBold) y += 2;
      doc.setFontSize(size);
      doc.setTextColor(30, 30, 30);

      const ws = words(block.runs, safe).map((w) => ({ ...w, style: forceBold ? (w.style.includes("italic") ? "bolditalic" : "bold") : w.style }));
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
  };
  drawBlocks(input.blocks);

  if (input.table && input.table.rows.length) {
    const t = input.table;
    const weightSum = t.columns.reduce((a, c) => a + c.weight, 0) || 1;
    const widths = t.columns.map((c) => (contentW * c.weight) / weightSum);
    const xs = widths.map((_, i) => MARGIN + widths.slice(0, i).reduce((a, w) => a + w, 0));
    const pad = 1.6;
    const cellX = (i: number) => (t.columns[i].align === "right" ? xs[i] + widths[i] - pad : xs[i] + pad);
    const header = () => {
      room(9);
      doc.setFillColor(brand[0], brand[1], brand[2]);
      doc.rect(MARGIN, y, contentW, 7, "F");
      doc.setFont(FONT, "bold");
      doc.setFontSize(9);
      doc.setTextColor(255, 255, 255);
      t.columns.forEach((c, i) => doc.text(safe(c.label), cellX(i), y + 4.8, { align: c.align === "right" ? "right" : "left" }));
      y += 7;
    };
    y += 2;
    header();
    doc.setFontSize(9.5);
    t.rows.forEach((row, r) => {
      doc.setFont(FONT, "normal");
      const cells = row.map((v, i) => doc.splitTextToSize(safe(v ?? ""), widths[i] - pad * 2) as string[]);
      const h = Math.max(...cells.map((c) => c.length)) * 4.4 + 2.6;
      if (y + h > pageH - BOTTOM) {
        newPage();
        header();
        doc.setFont(FONT, "normal");
        doc.setFontSize(9.5);
      }
      if (r % 2 === 1) {
        doc.setFillColor(246, 246, 246);
        doc.rect(MARGIN, y, contentW, h, "F");
      }
      doc.setTextColor(30, 30, 30);
      cells.forEach((lines, i) =>
        lines.forEach((ln, k) => doc.text(ln, cellX(i), y + 4.6 + k * 4.4, { align: t.columns[i].align === "right" ? "right" : "left" })),
      );
      y += h;
    });
    doc.setDrawColor(200, 200, 200);
    doc.setLineWidth(0.3);
    doc.line(MARGIN, y, pageW - MARGIN, y);
    y += 2;
    for (const row of t.totals ?? []) {
      room(6);
      doc.setFont(FONT, row.bold ? "bold" : "normal");
      doc.setFontSize(row.bold ? 11 : 9.5);
      doc.setTextColor(30, 30, 30);
      doc.text(safe(row.label), pageW - MARGIN - 45, y + 4.5, { align: "right" });
      doc.text(safe(row.value), pageW - MARGIN - pad, y + 4.5, { align: "right" });
      y += row.bold ? 6.5 : 5.2;
    }
    y += 5;
  }
  if (input.after?.length) drawBlocks(input.after);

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
    doc.text(safe(input.signer.name), centerX, y + 5, { align: "center" });
    if (input.signer.detail) {
      doc.setFont(FONT, "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(110, 110, 110);
      doc.text(safe(input.signer.detail), centerX, y + 9.5, { align: "center" });
    }
  }

  // Pie en cada página.
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont(FONT, "normal");
    doc.setFontSize(8);
    doc.setTextColor(140, 140, 140);
    doc.text(safe(`${input.letterhead.name} · Página ${i} de ${pages}`), pageW / 2, pageH - 10, { align: "center" });
  }

  return Buffer.from(doc.output("arraybuffer"));
}
