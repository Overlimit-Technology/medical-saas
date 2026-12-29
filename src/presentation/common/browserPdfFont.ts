import type jsPDF from "jspdf";
import { PDF_FONT_DIR, PDF_FONT_FILES, needsPdfFont, setupPdfFont, type PdfFontData } from "@/lib/documents/pdfFont";

let pending: Promise<PdfFontData | null> | null = null;

async function load(): Promise<PdfFontData | null> {
  const read = async (file: string) => {
    const res = await fetch(`/${PDF_FONT_DIR}/${file}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    let text = "";
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...Array.from(bytes.subarray(i, i + 0x8000)));
    return btoa(text);
  };
  const [normal, bold, italic, bolditalic] = await Promise.all([PDF_FONT_FILES.normal, PDF_FONT_FILES.bold, PDF_FONT_FILES.italic, PDF_FONT_FILES.bolditalic].map(read));
  return { normal, bold, italic, bolditalic };
}

/**
 * Los PDF que se arman en el navegador (ficha y resumen del paciente): todo lo que se escriba en `doc` desde aquí sale
 * legible. `text` es el contenido, para saber si hace falta bajar la letra. Sin internet sale con equivalentes.
 */
export async function browserPdfFont(doc: jsPDF, text: string) {
  if (needsPdfFont(text) && !pending) {
    pending = load().catch(() => {
      pending = null;
      return null;
    });
  }
  const { font, safe } = setupPdfFont(doc, needsPdfFont(text) ? await pending : null);
  const clean = (v: string | string[]) => (Array.isArray(v) ? v.map(safe) : safe(v));
  const original = { setFont: doc.setFont.bind(doc), text: doc.text.bind(doc), split: doc.splitTextToSize.bind(doc) };
  doc.setFont = (_name, style, weight) => original.setFont(font, style, weight);
  doc.text = ((value: string | string[], ...rest: unknown[]) => (original.text as (...a: unknown[]) => jsPDF)(clean(value), ...rest)) as typeof doc.text;
  doc.splitTextToSize = (value: string, ...rest) => original.split(safe(value), ...rest);
}
