import { readFileSync } from "node:fs";
import path from "node:path";
import { PDF_FONT_FILES, type PdfFontData } from "@/lib/documents/pdfFont";

let cached: PdfFontData | null = null;

/** Lee la letra de los documentos una sola vez. Si faltara, el documento sale igual con la letra de fábrica. */
export function pdfFontData(): PdfFontData | null {
  if (cached) return cached;
  try {
    // La ruta completa a la vista: así el despliegue sabe qué archivos tiene que llevar.
    const read = (file: string) => readFileSync(path.join(process.cwd(), "public", "fonts", "documentos", file)).toString("base64");
    cached = { normal: read(PDF_FONT_FILES.normal), bold: read(PDF_FONT_FILES.bold), italic: read(PDF_FONT_FILES.italic), bolditalic: read(PDF_FONT_FILES.bolditalic) };
    return cached;
  } catch (error) {
    console.error("[documentos] no se pudo leer la letra de los PDF:", error);
    return null;
  }
}
