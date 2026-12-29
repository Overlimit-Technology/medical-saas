import type { jsPDF } from "jspdf";
import { pdfSafe } from "./documentTemplate";

/**
 * F-007 · Letra de los PDF. Las que trae el PDF de fábrica solo tienen Latin-1, así que un texto con «≥», «Łukasz» o
 * griego se escribía con equivalentes. Si el documento lo necesita se incrusta Liberation Sans, que mide lo mismo que la
 * de siempre: el diseño no se mueve. Va solo con las letras usadas. Lo que tampoco está ahí (emojis) sigue con `pdfSafe`.
 */
export const PDF_FONT_FILES = {
  normal: "LiberationSans-Regular.ttf",
  bold: "LiberationSans-Bold.ttf",
  italic: "LiberationSans-Italic.ttf",
  bolditalic: "LiberationSans-BoldItalic.ttf",
} as const;
export const PDF_FONT_DIR = "fonts/documentos";
/** Cada estilo, en base64. */
export type PdfFontData = Record<keyof typeof PDF_FONT_FILES, string>;
export type PdfFont = { font: string; safe: (text: string) => string };

const spaces = (text: string) => text.normalize("NFC").replace(/[\u00a0\u2007\u202f\u2002\u2003\u2009\u200a]/g, " ").replace(/[\u200b-\u200d\u2060\ufeff]/g, "");
export const needsPdfFont = (text: string) => pdfSafe(text) !== spaces(text);

const FAMILY = "LiberationSans";

/** Prepara la letra del documento. `data` null = la de siempre, con equivalentes. */
export function setupPdfFont(doc: jsPDF, data: PdfFontData | null): PdfFont {
  if (!data) return { font: "helvetica", safe: pdfSafe };
  const before = doc.getFont();
  for (const style of Object.keys(PDF_FONT_FILES) as Array<keyof typeof PDF_FONT_FILES>) {
    doc.addFileToVFS(PDF_FONT_FILES[style], data[style]);
    doc.addFont(PDF_FONT_FILES[style], FAMILY, style);
  }
  doc.setFont(FAMILY, "normal");
  const known = (doc.getFont() as unknown as { metadata?: { cmap?: { unicode?: { codeMap?: Record<number, number> } } } }).metadata?.cmap?.unicode?.codeMap;
  doc.setFont(before.fontName, before.fontStyle);
  if (!known) return { font: "helvetica", safe: pdfSafe };
  return { font: FAMILY, safe: (text) => Array.from(spaces(text), (ch) => (ch === "\n" || known[ch.codePointAt(0)!] ? ch : pdfSafe(ch))).join("") };
}
